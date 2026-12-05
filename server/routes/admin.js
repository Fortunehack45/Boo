import { decryptMessage, generateId } from '../utils/crypto.js';

export function registerAdminRoutes(app, db, requireAuth) {
  const adminEmails = new Set(
    String(process.env.ADMIN_EMAILS || 'fortunedomination@gmail.com')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
  adminEmails.add('fortunedomination@gmail.com');

  function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
      const email = String(req.user?.email || '').trim().toLowerCase();
      const isAllowed = req.user?.role === 'admin' || (email && adminEmails.has(email));
      if (!isAllowed) {
        return res.status(403).json({ error: 'Admin access restricted.' });
      }
      next();
    });
  }

  app.get('/api/admin/stats', requireAdmin, async (_req, res) => {
    const activeCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const totalUsers = Number((await db.get("SELECT COUNT(*) as c FROM users WHERE role != 'admin'"))?.c || 0);
    const activeUsers = Number((await db.get("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND last_active_at >= ?", activeCutoff))?.c || 0);
    const maleUsers = Number((await db.get("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND sex = 'male'"))?.c || 0);
    const femaleUsers = Number((await db.get("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND sex = 'female'"))?.c || 0);
    const verifiedUsers = Number((await db.get("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND kyc_status = 'VERIFIED'"))?.c || 0);
    const totalPosts = Number((await db.get('SELECT COUNT(*) as c FROM posts'))?.c || 0);
    const totalMessages = Number((await db.get('SELECT COUNT(*) as c FROM messages'))?.c || 0);
    const activeSos = Number((await db.get("SELECT COUNT(*) as c FROM sos_alerts WHERE status = 'ACTIVE'"))?.c || 0);
    const totalReports = Number((await db.get('SELECT COUNT(*) as c FROM user_reports'))?.c || 0);
    const pendingOrgs = Number((await db.get("SELECT COUNT(*) as c FROM users WHERE org_status = 'PENDING'"))?.c || 0);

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
        pendingOrgs,
      },
    });
  });

  app.get('/api/admin/users', requireAdmin, async (_req, res) => {
    const users = await db.all(`
      SELECT
        u.id, u.email, u.phone, u.role, u.sex, u.display_alias, u.username,
        u.city, u.precise_location, u.kyc_status, u.last_active_at, u.created_at,
        COALESCE(w.available_balance_ngn, 0) as available_balance_ngn,
        COALESCE(w.pending_balance_ngn, 0) as pending_balance_ngn,
        (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id) as posts_count
      FROM users u
      LEFT JOIN wallets w ON w.user_id = u.id
      ORDER BY u.created_at DESC
    `);
    res.json({ users });
  });

  app.get('/api/admin/posts', requireAdmin, async (_req, res) => {
    const posts = await db.all(`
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
    `);
    res.json({ posts });
  });

  app.get('/api/admin/messages', requireAdmin, async (req, res) => {
    const decryptKey = String(req.query.decryptKey || '').trim();
    const rows = await db.all(`
      SELECT
        m.id, m.sender_id, m.recipient_id, m.body, m.media_type, m.created_at, m.edited_at,
        s.display_alias as sender_alias, s.username as sender_username,
        r.display_alias as recipient_alias, r.username as recipient_username
      FROM messages m
      JOIN users s ON s.id = m.sender_id
      JOIN users r ON r.id = m.recipient_id
      ORDER BY m.created_at DESC
      LIMIT 200
    `);

    const messages = rows.map((m) => ({
      ...m,
      encrypted_body: m.body,
      decrypted_body: decryptKey ? decryptMessage(m.body, decryptKey) : null,
    }));

    res.json({ messages, decrypted: Boolean(decryptKey) });
  });

  app.get('/api/admin/reports', requireAdmin, async (_req, res) => {
    const reports = await db.all(`
      SELECT
        ur.*,
        rep.username as reporter_username, rep.display_alias as reporter_alias,
        tgt.username as reported_username, tgt.display_alias as reported_alias
      FROM user_reports ur
      JOIN users rep ON rep.id = ur.reporter_id
      JOIN users tgt ON tgt.id = ur.reported_id
      ORDER BY ur.created_at DESC
      LIMIT 100
    `);
    res.json({ reports });
  });

  app.get('/api/admin/sos', requireAdmin, async (_req, res) => {
    const alerts = await db.all(`
      SELECT s.*, u.display_alias, u.username, u.phone
      FROM sos_alerts s
      JOIN users u ON u.id = s.user_id
      ORDER BY s.triggered_at DESC
      LIMIT 100
    `);
    res.json({ alerts });
  });

  app.get('/api/admin/organizations', requireAdmin, async (_req, res) => {
    const organizations = await db.all(`
      SELECT
        u.id, u.email, u.display_alias, u.username, u.avatar_url, u.kyc_status,
        u.is_organization, u.org_verified, u.org_name, u.org_registration_number, u.org_status,
        u.verified_at, u.created_at,
        (SELECT COUNT(*) FROM organization_affiliations oa WHERE oa.org_user_id = u.id) as affiliates_count
      FROM users u
      WHERE u.is_organization = 1 OR u.org_status != 'NONE'
      ORDER BY
        CASE WHEN u.org_status = 'PENDING' THEN 0 WHEN u.org_status = 'APPROVED' THEN 1 ELSE 2 END,
        u.created_at DESC
    `);
    res.json({
      organizations: organizations.map((o) => ({
        ...o,
        org_verified: Boolean(o.org_verified),
        affiliates_count: Number(o.affiliates_count || 0),
      })),
    });
  });

  app.post('/api/admin/organizations/:userId/review', requireAdmin, async (req, res) => {
    const action = String(req.body?.action || '').toLowerCase();
    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).json({ error: 'Action must be approve or reject.' });
    }
    const target = await db.get(
      'SELECT id, display_alias, username, org_name FROM users WHERE id = ?',
      req.params.userId
    );
    if (!target) return res.status(404).json({ error: 'Organization account not found.' });

    const now = new Date().toISOString();
    if (action === 'approve') {
      await db.run(`
        UPDATE users
        SET is_organization = 1,
            org_verified = 1,
            org_status = 'APPROVED',
            kyc_status = 'VERIFIED',
            verified_at = COALESCE(verified_at, ?)
        WHERE id = ?
      `, now, target.id);

      await db.run(`
        INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
        VALUES (?, ?, ?, 'FOLLOW', 'Organization Verified', ?, ?, 0, ?)
      `,
        generateId(),
        target.id,
        req.user.id,
        `${target.org_name || target.display_alias} is now a verified organization on Boo! Your shiny diamond-green badge is active.`,
        target.id,
        now
      );
    } else {
      await db.run(`
        UPDATE users
        SET org_verified = 0,
            org_status = 'REJECTED'
        WHERE id = ?
      `, target.id);

      await db.run(`
        INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
        VALUES (?, ?, ?, 'SAFETY', 'Organization Review Update', ?, ?, 0, ?)
      `,
        generateId(),
        target.id,
        req.user.id,
        `Your organization verification request for ${target.org_name || target.display_alias} was not approved. You can update your details and re-apply in Settings.`,
        target.id,
        now
      );
    }

    res.json({ ok: true, status: action === 'approve' ? 'APPROVED' : 'REJECTED' });
  });

  app.post('/api/admin/users/:userId/kyc', requireAdmin, async (req, res) => {
    const status = String(req.body?.status || '').toUpperCase();
    if (!['VERIFIED', 'REJECTED', 'UNVERIFIED'].includes(status)) {
      return res.status(400).json({ error: 'Invalid KYC status.' });
    }
    const target = await db.get('SELECT id, display_alias, username FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const now = new Date().toISOString();
    await db.run(
      `UPDATE users SET kyc_status = ?, verified_at = CASE WHEN ? = 'VERIFIED' THEN COALESCE(verified_at, ?) ELSE verified_at END WHERE id = ?`,
      status,
      status,
      now,
      target.id
    );
    res.json({ ok: true, kyc_status: status });
  });

  app.delete('/api/admin/posts/:postId', requireAdmin, async (req, res) => {
    const existing = await db.get('SELECT id FROM posts WHERE id = ?', req.params.postId);
    if (!existing) return res.status(404).json({ error: 'Post not found.' });
    await db.run('DELETE FROM posts WHERE id = ?', req.params.postId);
    res.json({ ok: true });
  });

  app.post('/api/admin/sos/:alertId/resolve', requireAdmin, async (req, res) => {
    const existing = await db.get('SELECT id FROM sos_alerts WHERE id = ?', req.params.alertId);
    if (!existing) return res.status(404).json({ error: 'SOS alert not found.' });
    await db.run(
      "UPDATE sos_alerts SET status = 'RESOLVED', resolved_at = ? WHERE id = ?",
      new Date().toISOString(),
      req.params.alertId
    );
    res.json({ ok: true });
  });
}
