import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_DAYS,
  generateId,
  generateRefreshToken,
  hashIp,
  hashRefreshToken,
  parseCookies,
  signToken,
} from '../utils/crypto.js';
import { getClientIp, logSecurityEvent } from './securityLogger.js';

const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PUBLIC_DOMAIN) ||
  Boolean(process.env.VERCEL);

const VAULT_COOKIE_NAME = 'boo_rt_vault';

function buildCookieAttrs(req, maxAgeSec) {
  const isHttps =
    IS_PROD ||
    req?.secure ||
    req?.headers?.['x-forwarded-proto'] === 'https';
  const attrs = [
    'HttpOnly',
    'Path=/api/auth',
    `Max-Age=${maxAgeSec}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) attrs.push('Secure');
  return attrs;
}

export function readVaultMap(req) {
  try {
    const cookies = parseCookies(req?.headers?.cookie || '');
    const raw = cookies[VAULT_COOKIE_NAME];
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function writeVaultMap(res, req, vault) {
  const entries = Object.entries(vault || {}).filter(([k, v]) => k && typeof v === 'string' && v);
  const trimmed = Object.fromEntries(entries.slice(-10));
  const maxAgeSec = entries.length > 0 ? REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 : 0;
  const parts = [
    `${VAULT_COOKIE_NAME}=${encodeURIComponent(JSON.stringify(trimmed))}`,
    ...buildCookieAttrs(req, maxAgeSec),
  ];
  res.append('Set-Cookie', parts.join('; '));
}

export function upsertAccountVaultCookie(res, req, userId, refreshToken) {
  if (!userId || !refreshToken) return;
  const vault = readVaultMap(req);
  delete vault[userId];
  vault[userId] = refreshToken;
  writeVaultMap(res, req, vault);
}

export function removeAccountFromVaultCookie(res, req, userId) {
  if (!userId) return;
  const vault = readVaultMap(req);
  if (userId in vault) {
    delete vault[userId];
    writeVaultMap(res, req, vault);
  }
}

export function setRefreshCookie(res, refreshToken, req) {
  const maxAgeSec = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`,
    ...buildCookieAttrs(req, maxAgeSec),
  ];
  res.append('Set-Cookie', parts.join('; '));
}

export function clearRefreshCookie(res, req) {
  const parts = [
    `${REFRESH_COOKIE_NAME}=`,
    ...buildCookieAttrs(req, 0),
  ];
  res.append('Set-Cookie', parts.join('; '));
}

export function isAndroidPlatformRequest(req) {
  const platform = String(req?.headers?.['x-boo-platform'] || req?.body?.platform || '').trim().toLowerCase();
  return platform === 'android';
}

export function extractRefreshToken(req) {
  const fromBody = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
  if (fromBody) return fromBody;
  if (isAndroidPlatformRequest(req)) {
    return '';
  }
  const accountUserId = typeof req.body?.accountUserId === 'string' ? req.body.accountUserId.trim() : '';
  if (accountUserId) {
    const vault = readVaultMap(req);
    return typeof vault[accountUserId] === 'string' ? vault[accountUserId] : '';
  }
  const cookies = parseCookies(req.headers?.cookie || '');
  return cookies[REFRESH_COOKIE_NAME] || '';
}

export async function issueSession(db, { user, req, familyId = null, sessionId = null }) {
  const sid = sessionId || generateId();
  const resolvedFamily = familyId || generateId();
  const refreshToken = generateRefreshToken();
  const refreshHash = hashRefreshToken(refreshToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const platform = String(req?.headers?.['x-boo-platform'] || req?.body?.platform || 'web').slice(0, 32);
  const userAgent = String(req?.headers?.['user-agent'] || '').slice(0, 180);
  const deviceLabel = String(req?.body?.deviceLabel || (platform === 'android' ? 'Boo Android' : 'Boo Web')).slice(0, 80);
  const ipHash = req ? hashIp(getClientIp(req)) : '';

  await db.run(
    `INSERT INTO user_sessions
      (id, user_id, family_id, refresh_token_hash, device_label, platform, ip_hash, user_agent, created_at, last_used_at, expires_at, revoked_at, replaced_by_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
    sid,
    user.id,
    resolvedFamily,
    refreshHash,
    deviceLabel,
    platform,
    ipHash,
    userAgent,
    nowIso,
    nowIso,
    expiresIso
  );

  const accessToken = signToken(
    { sub: user.id, role: user.role, sid },
    ACCESS_TOKEN_TTL_SECONDS
  );

  return {
    sessionId: sid,
    familyId: resolvedFamily,
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    expiresAt: expiresIso,
  };
}

/**
 * Rotates a refresh token atomically inside a database transaction.
 * If an already-rotated, raced, or revoked token from the family is presented, revokes the ENTIRE
 * token family immediately (refresh-token reuse detection) and logs a high-severity security event.
 */
export async function rotateSession(db, { rawRefreshToken, req, expectedUserId = null }) {
  if (!rawRefreshToken) {
    return { error: 'Refresh token required', code: 'REFRESH_TOKEN_MISSING', status: 401 };
  }
  const tokenHash = hashRefreshToken(rawRefreshToken);

  const runTx = async (tx) => {
    const sess = await tx.get('SELECT * FROM user_sessions WHERE refresh_token_hash = ?', tokenHash);
    if (!sess) {
      return {
        audit: {
          eventType: 'REFRESH_TOKEN_INVALID',
          severity: 'warn',
          userId: null,
          detail: { reason: 'unknown_refresh_token' },
        },
        response: { error: 'Invalid or expired refresh token', code: 'REFRESH_TOKEN_INVALID', status: 401 },
      };
    }

    if (expectedUserId && sess.user_id !== expectedUserId) {
      return {
        audit: {
          eventType: 'REFRESH_TOKEN_ACCOUNT_MISMATCH',
          severity: 'warn',
          userId: sess.user_id,
          detail: { expectedUserId, actualUserId: sess.user_id },
        },
        response: { error: 'Refresh token does not belong to the requested account', code: 'ACCOUNT_MISMATCH', status: 401 },
      };
    }

    const nowIso = new Date().toISOString();

    // Reuse detection: token was already rotated or revoked!
    if (sess.revoked_at || sess.replaced_by_id) {
      await tx.run(
        'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE family_id = ?',
        nowIso,
        sess.family_id
      );
      return {
        audit: {
          eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
          severity: 'critical',
          userId: sess.user_id,
          detail: { familyId: sess.family_id, sessionId: sess.id },
        },
        response: {
          error: 'Session compromised (token reuse detected). Please sign in again.',
          code: 'REFRESH_TOKEN_REUSE_DETECTED',
          status: 401,
        },
      };
    }

    if (sess.expires_at < nowIso) {
      await tx.run('UPDATE user_sessions SET revoked_at = ? WHERE id = ?', nowIso, sess.id);
      return {
        response: { error: 'Refresh token expired. Please sign in again.', code: 'REFRESH_TOKEN_EXPIRED', status: 401 },
      };
    }

    const user = await tx.get('SELECT id, role, email, username FROM users WHERE id = ?', sess.user_id);
    if (!user) {
      await tx.run('UPDATE user_sessions SET revoked_at = ? WHERE family_id = ?', nowIso, sess.family_id);
      return {
        response: { error: 'Account not found', code: 'ACCOUNT_NOT_FOUND', status: 401 },
      };
    }

    const nextSessionId = generateId();
    // Atomic conditional claim guarantees concurrent refresh requests can NEVER issue two valid replacements
    const claim = await tx.run(
      `UPDATE user_sessions
       SET revoked_at = ?, replaced_by_id = ?, last_used_at = ?
       WHERE id = ? AND revoked_at IS NULL AND replaced_by_id IS NULL`,
      nowIso,
      nextSessionId,
      nowIso,
      sess.id
    );
    if (!claim?.changes) {
      await tx.run(
        'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE family_id = ?',
        nowIso,
        sess.family_id
      );
      return {
        audit: {
          eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
          severity: 'critical',
          userId: sess.user_id,
          detail: { familyId: sess.family_id, sessionId: sess.id, reason: 'concurrent_rotation_race' },
        },
        response: {
          error: 'Session compromised (concurrent token reuse detected). Please sign in again.',
          code: 'REFRESH_TOKEN_REUSE_DETECTED',
          status: 401,
        },
      };
    }

    const next = await issueSession(tx, { user, req, familyId: sess.family_id, sessionId: nextSessionId });
    return { response: { user, session: next } };
  };

  const outcome = typeof db.transaction === 'function' ? await db.transaction(runTx) : await runTx(db);
  if (outcome.audit) {
    await logSecurityEvent(db, { ...outcome.audit, req });
  }
  return outcome.response;
}

export async function revokeSession(db, { sessionId = null, rawRefreshToken = null, userId = null }) {
  const nowIso = new Date().toISOString();
  if (rawRefreshToken) {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    if (userId) {
      await db.run(
        'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE refresh_token_hash = ? AND user_id = ?',
        nowIso,
        tokenHash,
        userId
      );
    } else {
      await db.run(
        'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE refresh_token_hash = ?',
        nowIso,
        tokenHash
      );
    }
  }
  if (sessionId) {
    if (userId) {
      await db.run(
        'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND user_id = ?',
        nowIso,
        sessionId,
        userId
      );
    } else {
      await db.run(
        'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?',
        nowIso,
        sessionId
      );
    }
  }
}

export async function revokeAllUserSessions(db, userId, exceptSessionId = null) {
  const nowIso = new Date().toISOString();
  if (exceptSessionId) {
    await db.run(
      'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ? AND id != ?',
      nowIso,
      userId,
      exceptSessionId
    );
  } else {
    await db.run(
      'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?',
      nowIso,
      userId
    );
  }
}
