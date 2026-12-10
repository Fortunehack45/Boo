import { verifyToken } from '../utils/crypto.js';

const lastActiveTouch = new Map();
const TOUCH_INTERVAL_MS = 60_000;

export function createAuthMiddleware(db) {
  return async function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const payload = verifyToken(token);
    if (!payload?.sub || typeof payload.exp !== 'number') {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }

    // Fail-closed: if the token is bound to a server-side session (`sid`), verify it is active
    if (payload.sid) {
      try {
        const sess = await db.get(
          'SELECT id, revoked_at, replaced_by_id, expires_at FROM user_sessions WHERE id = ? AND user_id = ?',
          payload.sid,
          payload.sub
        );
        const nowIso = new Date().toISOString();
        let sessionInvalid = !sess || (sess.expires_at && sess.expires_at < nowIso);
        if (!sessionInvalid && sess.revoked_at) {
          if (sess.replaced_by_id) {
            const replacement = await db.get(
              'SELECT id, revoked_at, expires_at FROM user_sessions WHERE id = ? AND user_id = ?',
              sess.replaced_by_id,
              payload.sub
            );
            const revokedAgeMs = Date.now() - new Date(sess.revoked_at).getTime();
            const replacementActive = Boolean(
              replacement && !replacement.revoked_at && (!replacement.expires_at || replacement.expires_at >= nowIso)
            );
            if (!replacementActive || revokedAgeMs > 60_000) {
              sessionInvalid = true;
            }
          } else {
            sessionInvalid = true;
          }
        }
        if (sessionInvalid) {
          return res.status(401).json({ error: 'Session has been revoked or expired. Please sign in again.' });
        }
      } catch (err) {
        console.error('[Boo Auth Error] Session verification failed closed:', err?.message || err);
        return res.status(503).json({ error: 'Session verification unavailable. Please retry.' });
      }
    }

    let user;
    try {
      user = await db.get(`
        SELECT
          id, email, phone, role, sex, display_alias, username, username_change_count,
          city, precise_location, bio, avatar_url, banner_url, show_location_on_posts,
          show_subscriptions_public, show_subscribers_public, show_subscribing_public,
          subscription_price_ngn, dob, kyc_status, safety_pins_configured,
          is_organization, org_verified, org_name, org_registration_number, org_status, verified_at,
          allow_tags, message_privacy, interests, is_ai_agent,
          created_at
        FROM users WHERE id = ?
      `, payload.sub);
    } catch (err) {
      console.error('[Boo Auth Error] User lookup failed closed:', err?.message || err);
      return res.status(503).json({ error: 'Authentication service unavailable. Please retry.' });
    }
    if (!user) {
      return res.status(401).json({ error: 'User account not found' });
    }
    user.safety_pins_configured = Boolean(user.safety_pins_configured);
    if (!user.phone || user.phone.startsWith('unset:')) user.phone = '';

    // Non-blocking, throttled presence update so auth never adds write latency to reads
    const nowMs = Date.now();
    const lastTouch = lastActiveTouch.get(user.id) || 0;
    if (nowMs - lastTouch > TOUCH_INTERVAL_MS) {
      lastActiveTouch.set(user.id, nowMs);
      db.run('UPDATE users SET last_active_at = ? WHERE id = ?', new Date(nowMs).toISOString(), user.id).catch(() => {});
    }

    req.user = user;
    req.sessionId = payload.sid || null;
    next();
  };
}
