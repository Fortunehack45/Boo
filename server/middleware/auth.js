import { verifyToken } from '../utils/crypto.js';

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
        city, precise_location, bio, avatar_url, banner_url, show_location_on_posts, show_subscriptions_public, show_subscribers_public, show_subscribing_public, subscription_price_ngn, dob, kyc_status, created_at
      FROM users WHERE id = ?
    `, payload.sub);
    if (!user) {
      return res.status(401).json({ error: 'User account not found' });
    }
    await db.run('UPDATE users SET last_active_at = ? WHERE id = ?', new Date().toISOString(), user.id);
    req.user = user;
    next();
  };
}
