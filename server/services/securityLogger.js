import crypto from 'node:crypto';
import { generateId, hashIp } from '../utils/crypto.js';

const REDACTED_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'passphrase',
  'auditpassphrase',
  'token',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'authorization',
  'cookie',
  'otp',
  'pin',
  'safepin',
  'duresspin',
  'documentnumber',
  'secret',
  'clientsecret',
  'client_secret',
  'webhooksecret',
  'apikey',
  'api_key',
  'verifier',
  'codeverifier',
  'code_verifier',
  'signature',
  'body',
  'message',
  'lat',
  'lng',
]);

function sanitizeDetail(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const lower = k.toLowerCase();
    if (
      REDACTED_KEYS.has(lower) ||
      lower.includes('token') ||
      lower.includes('secret') ||
      lower.includes('password') ||
      lower.includes('passphrase') ||
      (lower.includes('api') && lower.includes('key'))
    ) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeDetail(v, depth + 1);
    } else if (typeof v === 'string') {
      out[k] = v.slice(0, 240);
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      out[k] = v;
    }
  }
  return out;
}

export function attachRequestId(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const id =
    typeof incoming === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)
      ? incoming
      : crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function getClientIp(req) {
  const vercelFwd = req.headers?.['x-vercel-forwarded-for'];
  if (typeof vercelFwd === 'string' && vercelFwd.trim()) {
    return vercelFwd.split(',')[0].trim();
  }
  const cfIp = req.headers?.['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }
  const trueClientIp = req.headers?.['true-client-ip'];
  if (typeof trueClientIp === 'string' && trueClientIp.trim()) {
    return trueClientIp.trim();
  }
  if (req.ip && req.ip !== '127.0.0.1' && req.ip !== '::1' && req.ip !== '::ffff:127.0.0.1') {
    return req.ip;
  }
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export async function logSecurityEvent(db, { eventType, severity = 'info', userId = null, req = null, detail = {} }) {
  try {
    const ipHash = req ? hashIp(getClientIp(req)) : '';
    const requestId = req?.requestId || '';
    const path = req?.originalUrl ? String(req.originalUrl).split('?')[0].slice(0, 160) : '';
    const safeDetail = sanitizeDetail(detail);
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO security_events (id, event_type, severity, user_id, request_id, ip_hash, path, detail_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      generateId(),
      String(eventType || 'UNKNOWN').slice(0, 64),
      String(severity || 'info').slice(0, 16),
      userId || req?.user?.id || null,
      requestId,
      ipHash,
      path,
      JSON.stringify(safeDetail),
      now
    );
  } catch {
    // Non-fatal: security telemetry must never crash user requests
  }
}
