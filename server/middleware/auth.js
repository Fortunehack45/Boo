import { verifyToken, signToken } from '../utils/crypto.js';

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
    if (!payload?.sub) {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }
    const user = await db.get(`
      SELECT
        id, email, phone, role, sex, display_alias, username, username_change_count,
        city, precise_location, bio, avatar_url, banner_url, show_location_on_posts,
        show_subscriptions_public, show_subscribers_public, show_subscribing_public,
        subscription_price_ngn, dob, kyc_status, safety_pins_configured,
        is_organization, org_verified, org_name, org_registration_number, org_status, verified_at,
        allow_tags, message_privacy, interests,
        created_at
      FROM users WHERE id = ?
    `, payload.sub);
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

    // Sliding session: quietly re-issue the token once it is more than a day old so active
    // users are never signed out by a fixed expiry.
    const ageSeconds = payload.exp ? 60 * 60 * 24 * 90 - (payload.exp - Math.floor(nowMs / 1000)) : 0;
    if (ageSeconds > 60 * 60 * 24) {
      const { exp, ...claims } = payload;
      res.setHeader('X-Refresh-Token', signToken(claims));
    }

    req.user = user;
    next();
  };
}
