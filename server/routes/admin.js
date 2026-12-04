import { decryptMessage } from '../utils/crypto.js';

export function registerAdminRoutes(app, db, requireAuth) {
  function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
      if (
        req.user?.role !== 'admin' ||
        String(req.user?.email || '').toLowerCase() !== 'fortunedomination@gmail.com'
      ) {
        return res.status(403).json({ error: 'Admin access restricted.' });
      }
      next();
    });
  }

  app.get('/api/admin/stats', requireAdmin, (_req, res) => {
    const activeCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const totalUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role != 'admin'").get().c;
    const activeUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND last_active_at >= ?").get(activeCutoff).c;
    const maleUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND sex = 'male'").get().c;
    const femaleUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND sex = 'female'").get().c;
    const verifiedUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND kyc_status = 'VERIFIED'").get().c;
    const totalPosts = db.prepare('SELECT COUNT(*) as c FROM posts').get().c;
    const totalMessages = db.prepare('SELECT COUNT(*) as c FROM messages').get().c;
    const activeSos = db.prepare("SELECT COUNT(*) as c FROM sos_alerts WHERE status = 'ACTIVE'").get().c;
    const totalReports = db.prepare('SELECT COUNT(*) as c FROM user_reports').get().c;

    res.json({
      stats: {
        totalUsers,
        activeUsers,
        maleUsers,
        femaleUsers,
        verifiedUsers,
        totalPosts,
        totalMessages,
        activeSos,
        totalReports,
      },
    });
  });

  app.get('/api/admin/users', requireAdmin, (_req, res) => {
    const users = db.prepare(`
      SELECT
        u.id, u.email, u.phone, u.role, u.sex, u.display_alias, u.username,
        u.city, u.precise_location, u.kyc_status, u.last_active_at, u.created_at,
        COALESCE(w.available_balance_ngn, 0) as available_balance_ngn,
        COALESCE(w.pending_balance_ngn, 0) as pending_balance_ngn,
        (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id) as posts_count
      FROM users u
      LEFT JOIN wallets w ON w.user_id = u.id
      ORDER BY u.created_at DESC
    `).all();
    res.json({ users });
  });

  app.get('/api/admin/posts', requireAdmin, (_req, res) => {
    const posts = db.prepare(`
      SELECT
        p.id, p.author_id, p.content, p.post_type, p.subscribers_only,
        p.location_tag, p.views_count, p.created_at,
        u.display_alias as author_alias, u.username as author_username, u.sex as author_sex,
        (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) as likes_count,
        (SELECT COUNT(*) FROM post_comments pc WHERE pc.post_id = p.id) as comments_count
      FROM posts p
      JOIN users u ON u.id = p.author_id
      ORDER BY p.created_at DESC
      LIMIT 200
    `).all();
    res.json({ posts });
  });

  app.get('/api/admin/messages', requireAdmin, (req, res) => {
    const decryptKey = String(req.query.decryptKey || '').trim();
    const rows = db.prepare(`
      SELECT
        m.id, m.sender_id, m.recipient_id, m.body, m.media_type, m.created_at, m.edited_at,
        s.display_alias as sender_alias, s.username as sender_username,
        r.display_alias as recipient_alias, r.username as recipient_username
      FROM messages m
      JOIN users s ON s.id = m.sender_id
      JOIN users r ON r.id = m.recipient_id
      ORDER BY m.created_at DESC
      LIMIT 200
    `).all();

    const messages = rows.map((m) => ({
      ...m,
      encrypted_body: m.body,
      decrypted_body: decryptKey ? decryptMessage(m.body, decryptKey) : null,
    }));

    res.json({ messages, decrypted: Boolean(decryptKey) });
  });

  app.get('/api/admin/reports', requireAdmin, (_req, res) => {
    const reports = db.prepare(`
      SELECT
        ur.*,
        rep.username as reporter_username, rep.display_alias as reporter_alias,
        tgt.username as reported_username, tgt.display_alias as reported_alias
      FROM user_reports ur
      JOIN users rep ON rep.id = ur.reporter_id
      JOIN users tgt ON tgt.id = ur.reported_id
      ORDER BY ur.created_at DESC
      LIMIT 100
    `).all();
    res.json({ reports });
  });

  app.get('/api/admin/sos', requireAdmin, (_req, res) => {
    const alerts = db.prepare(`
      SELECT s.*, u.display_alias, u.username, u.phone
      FROM sos_alerts s
      JOIN users u ON u.id = s.user_id
      ORDER BY s.triggered_at DESC
      LIMIT 100
    `).all();
    res.json({ alerts });
  });
}
