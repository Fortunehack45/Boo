import { decryptMessage, generateId, hashIp } from '../utils/crypto.js';
import { getClientIp, logSecurityEvent } from '../services/securityLogger.js';
import { revokeAllUserSessions } from '../services/sessionService.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

export function registerAdminRoutes(app, db, requireAuth, options = {}) {
  const passthrough = (_req, _res, next) => next();
  const sensitiveLimiter = options.sensitiveLimiter || passthrough;
  const adminLimiter = createRateLimiter({
    db,
    name: 'admin',
    windowMs: 15 * 60_000,
    max: 300,
    message: 'Admin API rate limit reached.',
  });

  const envAdmins = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const adminEmails = new Set(envAdmins);
  // Keep bootstrap owner emails only when ADMIN_EMAILS env var is not explicitly configured
  if (adminEmails.size === 0) {
    adminEmails.add('fortunedomination@gmail.com');
    adminEmails.add('fortuneema7@gmail.com');
  }

  function isOwnerAdmin(user) {
    const email = String(user?.email || '').trim().toLowerCase();
    return Boolean(email && adminEmails.has(email));
  }

  function requireAdmin(req, res, next) {
    adminLimiter(req, res, () => {
      requireAuth(req, res, () => {
        const email = String(req.user?.email || '').trim().toLowerCase();
        const isAllowed = req.user?.role === 'admin' || (email && adminEmails.has(email));
        if (!isAllowed) {
          void logSecurityEvent(db, {
            eventType: 'ADMIN_ACCESS_DENIED',
            severity: 'high',
            userId: req.user?.id || null,
            req,
            detail: { role: req.user?.role || 'unknown' },
          });
          return res.status(403).json({ error: 'Admin access restricted.' });
        }
        next();
      });
    });
  }

  async function logAdminAction(actorOrReq, action, entityType, entityId, afterObj = null) {
    try {
      const actor = actorOrReq?.user || actorOrReq;
      const ipHash = actorOrReq?.headers ? hashIp(getClientIp(actorOrReq)) : '';
      await db.run(
        `INSERT INTO control_audit_logs (id, actor_id, actor_email, action, resource_type, resource_id, previous_json, new_json, ip_address, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        generateId(),
        actor?.id || null,
        actor?.email || '',
        action,
        entityType,
        String(entityId || ''),
        afterObj ? JSON.stringify(afterObj).slice(0, 1500) : null,
        ipHash,
        new Date().toISOString()
      );
    } catch {
      // non-fatal audit log
    }
  }

  async function safeCount(sql, ...params) {
    try {
      const row = await db.get(sql, ...params);
      return Number(row?.c || 0);
    } catch {
      return 0;
    }
  }

  // ---------------------------------------------------------------------------
  // 1. OVERVIEW TELEMETRY & 7-DAY GROWTH SERIES
  // ---------------------------------------------------------------------------
  app.get('/api/admin/stats', requireAdmin, async (_req, res) => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const activeCutoff = new Date(now - dayMs).toISOString();
    const weekCutoff = new Date(now - 7 * dayMs).toISOString();

    const [
      totalUsers,
      activeUsers,
      newUsers24h,
      newUsers7d,
      maleUsers,
      femaleUsers,
      verifiedUsers,
      verifiedOrgs,
      pendingOrgs,
      totalAffiliates,
      totalPosts,
      posts24h,
      totalComments,
      totalMessages,
      totalGroupMessages,
      totalCommunities,
      totalGroups,
      totalEmojis,
      activeSos,
      totalReports,
      totalBlocks,
      totalSubscriptions,
      walletAgg,
    ] = await Promise.all([
      safeCount("SELECT COUNT(*) as c FROM users WHERE role != 'admin'"),
      safeCount("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND last_active_at >= ?", activeCutoff),
      safeCount("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND created_at >= ?", activeCutoff),
      safeCount("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND created_at >= ?", weekCutoff),
      safeCount("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND sex = 'male'"),
      safeCount("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND sex = 'female'"),
      safeCount("SELECT COUNT(*) as c FROM users WHERE role != 'admin' AND kyc_status = 'VERIFIED'"),
      safeCount('SELECT COUNT(*) as c FROM users WHERE org_verified = 1'),
      safeCount("SELECT COUNT(*) as c FROM users WHERE org_status = 'PENDING'"),
      safeCount('SELECT COUNT(*) as c FROM organization_affiliations'),
      safeCount('SELECT COUNT(*) as c FROM posts'),
      safeCount('SELECT COUNT(*) as c FROM posts WHERE created_at >= ?', activeCutoff),
      safeCount('SELECT COUNT(*) as c FROM post_comments'),
      safeCount('SELECT COUNT(*) as c FROM messages'),
      safeCount('SELECT COUNT(*) as c FROM group_chat_messages'),
      safeCount('SELECT COUNT(*) as c FROM communities'),
      safeCount('SELECT COUNT(*) as c FROM group_chats'),
      safeCount('SELECT COUNT(*) as c FROM custom_emojis'),
      safeCount("SELECT COUNT(*) as c FROM sos_alerts WHERE status = 'ACTIVE'"),
      safeCount('SELECT COUNT(*) as c FROM user_reports'),
      safeCount('SELECT COUNT(*) as c FROM user_blocks'),
      safeCount('SELECT COUNT(*) as c FROM subscriptions'),
      db
        .get('SELECT COALESCE(SUM(available_balance_ngn),0) as avail, COALESCE(SUM(pending_balance_ngn),0) as pend FROM wallets')
        .catch(() => ({ avail: 0, pend: 0 })),
    ]);

    // 7-day trend buckets
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * dayMs);
      const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
      const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      const [uCount, pCount] = await Promise.all([
        safeCount('SELECT COUNT(*) as c FROM users WHERE created_at >= ? AND created_at < ?', start, end),
        safeCount('SELECT COUNT(*) as c FROM posts WHERE created_at >= ? AND created_at < ?', start, end),
      ]);
      days.push({ label, users: uCount, posts: pCount });
    }

    const mem = process.memoryUsage();
    res.json({
      stats: {
        totalUsers,
        activeUsers,
        newUsers24h,
        newUsers7d,
        maleUsers,
        femaleUsers,
        verifiedUsers,
        verifiedOrgs,
        pendingOrgs,
        totalAffiliates,
        totalPosts,
        posts24h,
        totalComments,
        totalMessages,
        totalGroupMessages,
        totalCommunities,
        totalGroups,
        totalEmojis,
        activeSos,
        totalReports,
        totalBlocks,
        totalSubscriptions,
        walletAvailableNgn: Number(walletAgg?.avail || 0),
        walletPendingNgn: Number(walletAgg?.pend || 0),
      },
      trends: days,
      system: {
        uptimeSec: Math.floor(process.uptime()),
        nodeVersion: process.version,
        rssMb: Math.round(mem.rss / (1024 * 1024)),
        heapMb: Math.round(mem.heapUsed / (1024 * 1024)),
        dbEngine: process.env.DATABASE_URL ? 'PostgreSQL' : 'SQLite',
        serverTime: new Date().toISOString(),
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 2. USERS MANAGEMENT (LIST, EDIT, KYC, WALLET, NOTIFY, RESET PINS, DELETE)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/users', requireAdmin, async (_req, res) => {
    const users = await db.all(`
      SELECT
        u.id, u.email, u.phone, u.role, u.sex, u.display_alias, u.username,
        u.username_change_count, u.avatar_url, u.avatar_shape, u.bio,
        u.city, u.precise_location, u.kyc_status, u.org_verified, u.org_name,
        u.org_status, u.last_active_at, u.created_at,
        COALESCE(w.available_balance_ngn, 0) as available_balance_ngn,
        COALESCE(w.pending_balance_ngn, 0) as pending_balance_ngn,
        (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id) as posts_count,
        (SELECT COUNT(*) FROM follows f WHERE f.target_user_id = u.id) as followers_count,
        (SELECT COUNT(*) FROM user_reports ur WHERE ur.reported_id = u.id) as reports_count
      FROM users u
      LEFT JOIN wallets w ON w.user_id = u.id
      ORDER BY u.created_at DESC
    `);
    res.json({
      users: users.map((u) => ({
        ...u,
        org_verified: Boolean(u.org_verified),
        posts_count: Number(u.posts_count || 0),
        followers_count: Number(u.followers_count || 0),
        reports_count: Number(u.reports_count || 0),
      })),
    });
  });

  app.patch('/api/admin/users/:userId', requireAdmin, async (req, res) => {
    const target = await db.get('SELECT * FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const updates = [];
    const params = [];
    const changes = {};
    let roleChanged = false;

    if (typeof req.body?.display_alias === 'string' && req.body.display_alias.trim().length >= 2) {
      const v = req.body.display_alias.trim().slice(0, 15);
      updates.push('display_alias = ?');
      params.push(v);
      changes.display_alias = v;
    }
    if (typeof req.body?.username === 'string' && req.body.username.trim()) {
      const v = req.body.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 15);
      if (v.length >= 3 && v !== target.username) {
        const clash = await db.get('SELECT id FROM users WHERE lower(username) = ? AND id != ?', v, target.id);
        if (clash) return res.status(409).json({ error: `@${v} is already taken.` });
        updates.push('username = ?');
        params.push(v);
        changes.username = v;
      }
    }
    if (typeof req.body?.bio === 'string') {
      const v = req.body.bio.trim().slice(0, 300);
      updates.push('bio = ?');
      params.push(v);
      changes.bio = v;
    }
    if (typeof req.body?.city === 'string' && req.body.city.trim()) {
      const v = req.body.city.trim().slice(0, 40);
      updates.push('city = ?');
      params.push(v);
      changes.city = v;
    }
    if (['provider', 'client', 'admin'].includes(req.body?.role)) {
      const nextRole = req.body.role;
      if (nextRole !== target.role) {
        if (target.id === req.user.id && nextRole !== 'admin') {
          return res.status(400).json({ error: 'You cannot demote your own admin account.' });
        }
        if ((nextRole === 'admin' || target.role === 'admin') && !isOwnerAdmin(req.user)) {
          await logSecurityEvent(db, {
            eventType: 'ADMIN_PRIVILEGE_ESCALATION_BLOCKED',
            severity: 'high',
            userId: req.user.id,
            req,
            detail: { targetUserId: target.id, requestedRole: nextRole, currentRole: target.role },
          });
          return res.status(403).json({ error: 'Only platform owners may grant or revoke admin privileges.' });
        }
        roleChanged = true;
      }
      updates.push('role = ?');
      params.push(nextRole);
      changes.role = nextRole;
    }
    if (typeof req.body?.org_verified === 'boolean') {
      updates.push('org_verified = ?', 'is_organization = ?', 'org_status = ?');
      params.push(req.body.org_verified ? 1 : 0, req.body.org_verified ? 1 : 0, req.body.org_verified ? 'APPROVED' : 'NONE');
      changes.org_verified = req.body.org_verified;
    }
    if (typeof req.body?.org_name === 'string') {
      const v = req.body.org_name.trim().slice(0, 60);
      updates.push('org_name = ?');
      params.push(v);
      changes.org_name = v;
    }
    if (req.body?.resetUsernameCount === true) {
      updates.push('username_change_count = 0');
      changes.username_change_count = 0;
    }

    if (!updates.length) return res.status(400).json({ error: 'No valid fields provided.' });
    params.push(target.id);
    await db.run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, ...params);
    if (req.body?.org_verified === false) {
      await db.run('DELETE FROM organization_affiliations WHERE org_user_id = ?', target.id);
    }
    if (roleChanged) {
      await revokeAllUserSessions(db, target.id);
      await db.run(
        'UPDATE oauth_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
        new Date().toISOString(),
        target.id
      );
      await logSecurityEvent(db, {
        eventType: 'ADMIN_ROLE_CHANGED',
        severity: 'high',
        userId: req.user.id,
        req,
        detail: { targetUserId: target.id, previousRole: target.role, newRole: changes.role },
      });
    }
    await logAdminAction(req, 'USER_UPDATE', 'user', target.id, changes);
    res.json({ ok: true, changes });
  });

  app.post('/api/admin/users/:userId/kyc', requireAdmin, async (req, res) => {
    const status = String(req.body?.status || '').toUpperCase();
    if (!['VERIFIED', 'REJECTED', 'UNVERIFIED'].includes(status)) {
      return res.status(400).json({ error: 'Invalid KYC status.' });
    }
    const target = await db.get('SELECT id, display_alias, username, org_verified FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const now = new Date().toISOString();
    await db.run(
      `UPDATE users SET kyc_status = ?, verified_at = CASE WHEN ? = 'VERIFIED' THEN COALESCE(verified_at, ?) ELSE verified_at END WHERE id = ?`,
      status,
      status,
      now,
      target.id
    );
    let withdrewAffiliates = false;
    if (status !== 'VERIFIED' && !target.org_verified) {
      const delRes = await db.run('DELETE FROM organization_affiliations WHERE affiliate_user_id = ?', target.id);
      withdrewAffiliates = Number(delRes?.changes || 0) > 0;
    }
    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, NULL, 'SAFETY', 'Verification Status Update', ?, ?, 0, ?)`,
      generateId(),
      target.id,
      status === 'VERIFIED'
        ? 'Boo has approved your verification! Your emerald checkmark and Premium perks are now live.'
        : withdrewAffiliates
          ? `Boo updated your account verification status to ${status}. Your organization affiliation badge was automatically withdrawn.`
          : `Boo updated your account verification status to ${status}.`,
      target.id,
      now
    );
    await logAdminAction(req, `KYC_${status}`, 'user', target.id, { username: target.username, withdrewAffiliates });
    res.json({ ok: true, kyc_status: status, withdrewAffiliates });
  });

  app.post('/api/admin/users/:userId/premium', requireAdmin, async (req, res) => {
    const grant = Boolean(req.body?.premium);
    const target = await db.get('SELECT id, display_alias, username, org_verified FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const now = new Date().toISOString();
    const nextStatus = grant ? 'VERIFIED' : 'UNVERIFIED';
    await db.run(
      `UPDATE users SET kyc_status = ?, verified_at = CASE WHEN ? = 'VERIFIED' THEN COALESCE(verified_at, ?) ELSE verified_at END WHERE id = ?`,
      nextStatus,
      nextStatus,
      now,
      target.id
    );
    let withdrewAffiliates = false;
    if (!grant && !target.org_verified) {
      const delRes = await db.run('DELETE FROM organization_affiliations WHERE affiliate_user_id = ?', target.id);
      withdrewAffiliates = Number(delRes?.changes || 0) > 0;
    }
    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, NULL, 'SAFETY', ?, ?, ?, 0, ?)`,
      generateId(),
      target.id,
      grant ? 'Premium Account Activated' : 'Premium Status Updated',
      grant
        ? 'Boo granted your account Premium (Verified)! Your verification badge and Premium perks are now active.'
        : withdrewAffiliates
          ? 'Your Premium (Verified) status was removed, and your organization affiliation badge was automatically withdrawn.'
          : 'Your Premium (Verified) status was removed.',
      target.id,
      now
    );
    await logAdminAction(req, grant ? 'ADMIN_GRANT_PREMIUM' : 'ADMIN_REVOKE_PREMIUM', 'user', target.id, {
      username: target.username,
      withdrewAffiliates,
    });
    res.json({ ok: true, kyc_status: nextStatus, isPremium: grant, withdrewAffiliates });
  });

  app.post('/api/admin/users/:userId/wallet', requireAdmin, async (req, res) => {
    const amount = Math.round(Number(req.body?.amountNgn || 0));
    const reason = String(req.body?.reason || 'Admin wallet adjustment').trim().slice(0, 140);
    if (!Number.isFinite(amount) || amount === 0) {
      return res.status(400).json({ error: 'Enter a non-zero ₦ amount (positive to credit, negative to debit).' });
    }
    const target = await db.get('SELECT id, display_alias, username FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const now = new Date().toISOString();
    const wallet = await db.get('SELECT * FROM wallets WHERE user_id = ?', target.id);
    if (!wallet) {
      await db.run(
        'INSERT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, updated_at) VALUES (?, ?, 0, ?)',
        target.id,
        Math.max(0, amount),
        now
      );
    } else {
      const nextBal = Math.max(0, Number(wallet.available_balance_ngn || 0) + amount);
      await db.run('UPDATE wallets SET available_balance_ngn = ?, updated_at = ? WHERE user_id = ?', nextBal, now, target.id);
    }
    const txId = generateId();
    await db.run(
      `INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
       VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?, 'ADMIN_ADJUST', ?)`,
      txId,
      target.id,
      amount > 0 ? 'CREDIT' : 'DEBIT',
      Math.abs(amount),
      `ADM-${txId.slice(0, 12).toUpperCase()}`,
      reason,
      now
    );
    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, NULL, 'PAYMENT', ?, ?, ?, 0, ?)`,
      generateId(),
      target.id,
      amount > 0 ? 'Wallet Credited' : 'Wallet Adjusted',
      `${amount > 0 ? '+' : '-'}₦${Math.abs(amount).toLocaleString('en-NG')} · ${reason}`,
      target.id,
      now
    );
    await logAdminAction(req, 'WALLET_ADJUST', 'user', target.id, { amount, reason });
    const updated = await db.get('SELECT available_balance_ngn FROM wallets WHERE user_id = ?', target.id);
    res.json({ ok: true, available_balance_ngn: Number(updated?.available_balance_ngn || 0) });
  });

  app.post('/api/admin/users/:userId/notify', requireAdmin, async (req, res) => {
    const title = String(req.body?.title || 'Notice from Boo').trim().slice(0, 80);
    const body = String(req.body?.body || '').trim().slice(0, 300);
    if (!body) return res.status(400).json({ error: 'Message body is required.' });
    const target = await db.get('SELECT id, username FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, NULL, 'SAFETY', ?, ?, NULL, 0, ?)`,
      generateId(),
      target.id,
      title,
      body,
      new Date().toISOString()
    );
    await logAdminAction(req, 'DIRECT_NOTIFY', 'user', target.id, { title });
    res.json({ ok: true });
  });

  app.post('/api/admin/users/:userId/reset-pins', requireAdmin, async (req, res) => {
    const target = await db.get('SELECT id, username FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    await db.run('UPDATE users SET safe_pin_hash = NULL, duress_pin_hash = NULL, safety_pins_configured = 0 WHERE id = ?', target.id);
    await logAdminAction(req, 'RESET_PINS', 'user', target.id, { username: target.username });
    res.json({ ok: true });
  });

  app.delete('/api/admin/users/:userId', requireAdmin, async (req, res) => {
    if (req.params.userId === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own admin account.' });
    }
    const target = await db.get('SELECT id, username, role FROM users WHERE id = ?', req.params.userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.role === 'admin') {
      return res.status(403).json({ error: 'Demote admin role before deleting this account.' });
    }
    await revokeAllUserSessions(db, target.id);
    await db.run(
      'UPDATE oauth_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
      new Date().toISOString(),
      target.id
    );
    await db.run('DELETE FROM users WHERE id = ?', target.id);
    await logAdminAction(req, 'USER_DELETE', 'user', target.id, { username: target.username });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 3. ORGANIZATIONS & AFFILIATES
  // ---------------------------------------------------------------------------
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

    const allAffs = await db.all(`
      SELECT oa.org_user_id, oa.role_label, oa.role_label as role_title, u.id, u.id as user_id, u.display_alias, u.username, u.avatar_url
      FROM organization_affiliations oa
      JOIN users u ON u.id = oa.affiliate_user_id
      ORDER BY oa.created_at DESC
    `);
    const affByOrg = new Map();
    for (const a of allAffs) {
      if (!affByOrg.has(a.org_user_id)) affByOrg.set(a.org_user_id, []);
      affByOrg.get(a.org_user_id).push(a);
    }

    res.json({
      organizations: organizations.map((o) => ({
        ...o,
        org_verified: Boolean(o.org_verified),
        affiliates_count: Number(o.affiliates_count || 0),
        affiliates: affByOrg.get(o.id) || [],
      })),
    });
  });

  app.post('/api/admin/organizations/:userId/review', requireAdmin, async (req, res) => {
    const action = String(req.body?.action || req.body?.decision || '').toLowerCase();
    if (!['approve', 'reject', 'revoke'].includes(action)) {
      return res.status(400).json({ error: 'Action must be approve, reject, or revoke.' });
    }
    const target = await db.get(
      'SELECT id, display_alias, username, org_name FROM users WHERE id = ?',
      req.params.userId
    );
    if (!target) return res.status(404).json({ error: 'Organization account not found.' });

    const now = new Date().toISOString();
    if (action === 'approve') {
      await db.run(
        `UPDATE users
         SET is_organization = 1, org_verified = 1, org_status = 'APPROVED',
             kyc_status = 'VERIFIED', verified_at = COALESCE(verified_at, ?)
         WHERE id = ?`,
        now,
        target.id
      );
      await db.run(
        `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
         VALUES (?, ?, NULL, 'FOLLOW', 'Organization Verified', ?, ?, 0, ?)`,
        generateId(),
        target.id,
        `Boo has verified ${target.org_name || target.display_alias} as an organization! Your shiny diamond-green badge is active.`,
        target.id,
        now
      );
    } else {
      const nextStatus = action === 'revoke' ? 'NONE' : 'REJECTED';
      await db.run('UPDATE users SET org_verified = 0, org_status = ? WHERE id = ?', nextStatus, target.id);
      await db.run('DELETE FROM organization_affiliations WHERE org_user_id = ?', target.id);
      await db.run(
        `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
         VALUES (?, ?, NULL, 'SAFETY', 'Organization Review Update', ?, ?, 0, ?)`,
        generateId(),
        target.id,
        action === 'revoke'
          ? `Boo has revoked organization verification for ${target.org_name || target.display_alias}.`
          : `Boo did not approve the organization verification request for ${target.org_name || target.display_alias}. You can update your details and re-apply in Settings.`,
        target.id,
        now
      );
    }
    await logAdminAction(req, `ORG_${action.toUpperCase()}`, 'organization', target.id, { username: target.username });
    res.json({ ok: true, status: action === 'approve' ? 'APPROVED' : action === 'revoke' ? 'NONE' : 'REJECTED' });
  });

  app.post('/api/admin/organizations/:orgId/affiliates', requireAdmin, async (req, res) => {
    const rawHandle = String(req.body?.username || '').trim().replace(/^@/, '').toLowerCase();
    const roleLabel = String(req.body?.roleLabel || req.body?.roleTitle || '').trim().slice(0, 60);
    if (!rawHandle) return res.status(400).json({ error: 'Username is required.' });
    const target = await db.get(
      'SELECT id, display_alias, username, avatar_url, kyc_status, org_verified FROM users WHERE lower(username) = ?',
      rawHandle
    );
    if (!target) return res.status(404).json({ error: `No user found with @${rawHandle}.` });
    if (target.kyc_status !== 'VERIFIED' && !target.org_verified) {
      return res.status(400).json({
        error: `@${target.username} must be verified first before they can be affiliated with an organization.`,
      });
    }
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO organization_affiliations (org_user_id, affiliate_user_id, role_label, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (org_user_id, affiliate_user_id) DO UPDATE SET role_label = excluded.role_label`,
      req.params.orgId,
      target.id,
      roleLabel,
      now
    );
    await logAdminAction(req, 'ADMIN_ADD_AFFILIATE', 'organization', req.params.orgId, { username: target.username, roleLabel });
    res.status(201).json({ ok: true, affiliate: { ...target, user_id: target.id, role_label: roleLabel, role_title: roleLabel } });
  });

  app.delete('/api/admin/organizations/:orgId/affiliates/:userId', requireAdmin, async (req, res) => {
    await db.run(
      'DELETE FROM organization_affiliations WHERE org_user_id = ? AND affiliate_user_id = ?',
      req.params.orgId,
      req.params.userId
    );
    await logAdminAction(req, 'ADMIN_REMOVE_AFFILIATE', 'organization', req.params.orgId, { userId: req.params.userId });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 4. CONTENT MODERATION (POSTS & COMMENTS)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/posts', requireAdmin, async (_req, res) => {
    const posts = await db.all(`
      SELECT
        p.id, p.author_id, p.content, p.post_type, p.subscribers_only,
        p.media_url, p.media_items, p.location_tag, p.views_count, p.created_at,
        u.display_alias as author_alias, u.username as author_username, u.sex as author_sex,
        (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) as likes_count,
        (SELECT COUNT(*) FROM post_comments pc WHERE pc.post_id = p.id) as comments_count
      FROM posts p
      JOIN users u ON u.id = p.author_id
      ORDER BY p.created_at DESC
      LIMIT 250
    `);
    res.json({ posts });
  });

  app.patch('/api/admin/posts/:postId', requireAdmin, async (req, res) => {
    const existing = await db.get('SELECT id, subscribers_only FROM posts WHERE id = ?', req.params.postId);
    if (!existing) return res.status(404).json({ error: 'Post not found.' });
    if (typeof req.body?.subscribers_only === 'boolean') {
      await db.run('UPDATE posts SET subscribers_only = ? WHERE id = ?', req.body.subscribers_only ? 1 : 0, existing.id);
      await logAdminAction(req, 'POST_LOCK_TOGGLE', 'post', existing.id, { subscribers_only: req.body.subscribers_only });
    }
    res.json({ ok: true });
  });

  app.delete('/api/admin/posts/:postId', requireAdmin, async (req, res) => {
    const existing = await db.get('SELECT id FROM posts WHERE id = ?', req.params.postId);
    if (!existing) return res.status(404).json({ error: 'Post not found.' });
    await db.run('DELETE FROM posts WHERE id = ?', req.params.postId);
    await logAdminAction(req, 'POST_DELETE', 'post', req.params.postId);
    res.json({ ok: true });
  });

  app.get('/api/admin/comments', requireAdmin, async (_req, res) => {
    const comments = await db.all(`
      SELECT c.id, c.post_id, c.author_id, c.content, c.created_at,
             u.display_alias as author_alias, u.username as author_username
      FROM post_comments c
      JOIN users u ON u.id = c.author_id
      ORDER BY c.created_at DESC
      LIMIT 200
    `);
    res.json({ comments });
  });

  app.delete('/api/admin/comments/:commentId', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM post_comments WHERE id = ?', req.params.commentId);
    await logAdminAction(req, 'COMMENT_DELETE', 'comment', req.params.commentId);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 5. MESSAGES, REPORTS, SOS & BLOCKS
  // ---------------------------------------------------------------------------
  async function loadAuditMessages({ limit = 200, decryptKey = '', req = null }) {
    const clampedLimit = Math.max(1, Math.min(200, Number(limit) || 200));
    const rows = await db.all(`
      SELECT
        m.id, m.sender_id, m.recipient_id, m.body, m.media_type, m.created_at, m.edited_at,
        s.display_alias as sender_alias, s.username as sender_username,
        r.display_alias as recipient_alias, r.username as recipient_username
      FROM messages m
      JOIN users s ON s.id = m.sender_id
      JOIN users r ON r.id = m.recipient_id
      ORDER BY m.created_at DESC
      LIMIT ?
    `, clampedLimit);

    const messages = rows.map((m) => ({
      ...m,
      encrypted_body: m.body,
      decrypted_body: decryptKey ? decryptMessage(m.body, decryptKey) : null,
    }));

    if (decryptKey) {
      await logSecurityEvent(db, {
        eventType: 'ADMIN_DM_DECRYPT_AUDIT',
        severity: 'warn',
        userId: req?.user?.id || null,
        req,
        detail: { count: messages.length },
      });
      await logAdminAction(req || req?.user, 'DM_DECRYPT_AUDIT', 'messages', 'batch', { count: messages.length });
    }

    return { messages, decrypted: Boolean(decryptKey) };
  }

  app.get('/api/admin/messages', requireAdmin, async (req, res) => {
    if (req.query.decryptKey !== undefined || req.query.passphrase !== undefined) {
      return res.status(400).json({
        error: 'Passphrase must be passed via the X-Boo-Audit-Passphrase header or POST /api/admin/messages/audit, never in URL query strings.',
      });
    }
    const decryptKey = String(req.headers['x-boo-audit-passphrase'] || '').trim();
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 200)));
    const result = await loadAuditMessages({ limit, decryptKey, req });
    res.json(result);
  });

  app.post('/api/admin/messages/audit', requireAdmin, sensitiveLimiter, async (req, res) => {
    const decryptKey = String(req.body?.passphrase || req.headers['x-boo-audit-passphrase'] || '').trim();
    const limit = Math.max(1, Math.min(200, Number(req.body?.limit || 200)));
    const result = await loadAuditMessages({ limit, decryptKey, req });
    res.json(result);
  });

  app.delete('/api/admin/messages/:messageId', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM messages WHERE id = ?', req.params.messageId);
    await logAdminAction(req, 'DM_DELETE', 'message', req.params.messageId);
    res.json({ ok: true });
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
      LIMIT 150
    `);
    res.json({ reports });
  });

  app.delete('/api/admin/reports/:reportId', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM user_reports WHERE id = ?', req.params.reportId);
    await logAdminAction(req, 'REPORT_DISMISS', 'report', req.params.reportId);
    res.json({ ok: true });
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

  app.post('/api/admin/sos/:alertId/resolve', requireAdmin, async (req, res) => {
    const existing = await db.get('SELECT id, status FROM sos_alerts WHERE id = ?', req.params.alertId);
    if (!existing) return res.status(404).json({ error: 'SOS alert not found.' });
    const reopen = Boolean(req.body?.reopen || String(req.body?.status || '').toUpperCase() === 'ACTIVE');
    await db.run(
      'UPDATE sos_alerts SET status = ?, resolved_at = ? WHERE id = ?',
      reopen ? 'ACTIVE' : 'RESOLVED',
      reopen ? null : new Date().toISOString(),
      req.params.alertId
    );
    await logAdminAction(req, reopen ? 'SOS_REOPEN' : 'SOS_RESOLVE', 'sos', req.params.alertId);
    res.json({ ok: true, status: reopen ? 'ACTIVE' : 'RESOLVED' });
  });

  app.get('/api/admin/blocks', requireAdmin, async (_req, res) => {
    const blocks = await db.all(`
      SELECT ub.blocker_id, ub.blocked_id, ub.created_at,
             b1.username as blocker_username, b1.display_alias as blocker_alias,
             b2.username as blocked_username, b2.display_alias as blocked_alias
      FROM user_blocks ub
      JOIN users b1 ON b1.id = ub.blocker_id
      JOIN users b2 ON b2.id = ub.blocked_id
      ORDER BY ub.created_at DESC
      LIMIT 150
    `);
    res.json({ blocks });
  });

  // ---------------------------------------------------------------------------
  // 6. SPACES: COMMUNITIES, GROUP CHATS & CUSTOM EMOJIS
  // ---------------------------------------------------------------------------
  app.get('/api/admin/communities', requireAdmin, async (_req, res) => {
    const communities = await db.all(`
      SELECT c.id, c.name, c.slug, c.description, c.join_mode as join_policy, c.is_disabled, c.created_at,
             u.username as creator_username, u.display_alias as creator_alias,
             (SELECT COUNT(*) FROM community_members cm WHERE cm.community_id = c.id) as members_count,
             (SELECT COUNT(*) FROM posts p WHERE p.community_id = c.id) as posts_count
      FROM communities c
      LEFT JOIN users u ON u.id = c.creator_id
      ORDER BY c.created_at DESC
      LIMIT 150
    `);
    res.json({ communities });
  });

  app.delete('/api/admin/communities/:communityId', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM communities WHERE id = ?', req.params.communityId);
    await logAdminAction(req, 'COMMUNITY_DELETE', 'community', req.params.communityId);
    res.json({ ok: true });
  });

  app.get('/api/admin/groups', requireAdmin, async (_req, res) => {
    const groups = await db.all(`
      SELECT g.id, g.name, g.only_admins_send, g.created_at,
             u.username as creator_username,
             (SELECT COUNT(*) FROM group_chat_members gm WHERE gm.group_id = g.id) as members_count,
             (SELECT COUNT(*) FROM group_chat_messages m WHERE m.group_id = g.id) as messages_count
      FROM group_chats g
      LEFT JOIN users u ON u.id = g.creator_id
      ORDER BY g.created_at DESC
      LIMIT 150
    `);
    res.json({ groups });
  });

  app.delete('/api/admin/groups/:groupId', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM group_chats WHERE id = ?', req.params.groupId);
    await logAdminAction(req, 'GROUP_DELETE', 'group', req.params.groupId);
    res.json({ ok: true });
  });

  app.get('/api/admin/emojis', requireAdmin, async (_req, res) => {
    const emojis = await db.all(`
      SELECT e.id, e.shortcode, e.image_url, e.is_animated, e.created_at,
             u.username as creator_username
      FROM custom_emojis e
      LEFT JOIN users u ON u.id = e.creator_id
      ORDER BY e.created_at DESC
      LIMIT 200
    `);
    res.json({ emojis });
  });

  app.delete('/api/admin/emojis/:emojiId', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM custom_emojis WHERE id = ?', req.params.emojiId);
    await logAdminAction(req, 'EMOJI_DELETE', 'emoji', req.params.emojiId);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 7. BROADCASTS, TRANSACTIONS, MAINTENANCE & AUDIT LOGS
  // ---------------------------------------------------------------------------
  app.post('/api/admin/broadcast', requireAdmin, async (req, res) => {
    const title = String(req.body?.title || 'Boo Announcement').trim().slice(0, 80);
    const body = String(req.body?.body || '').trim().slice(0, 320);
    const audience = String(req.body?.audience || 'all').toLowerCase();
    if (!body) return res.status(400).json({ error: 'Announcement message is required.' });

    let sql = "SELECT id FROM users WHERE role != 'admin'";
    if (audience === 'verified') sql = "SELECT id FROM users WHERE kyc_status = 'VERIFIED'";
    else if (audience === 'organizations' || audience === 'orgs') sql = 'SELECT id FROM users WHERE org_verified = 1';
    else if (audience === 'providers') sql = "SELECT id FROM users WHERE role = 'provider'";

    const recipients = await db.all(sql);
    const now = new Date().toISOString();
    for (const r of recipients) {
      await db.run(
        `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
         VALUES (?, ?, NULL, 'SAFETY', ?, ?, NULL, 0, ?)`,
        generateId(),
        r.id,
        title,
        body,
        now
      );
    }
    await logAdminAction(req, 'BROADCAST', 'announcement', audience, { title, count: recipients.length });
    res.json({ ok: true, sentCount: recipients.length });
  });

  app.get('/api/admin/transactions', requireAdmin, async (_req, res) => {
    const transactions = await db
      .all(`
        SELECT wt.*, u.username, u.display_alias
        FROM wallet_transactions wt
        JOIN users u ON u.id = wt.user_id
        ORDER BY wt.created_at DESC
        LIMIT 150
      `)
      .catch(() => []);
    res.json({ transactions });
  });

  app.post('/api/admin/maintenance/purge-notifications', requireAdmin, async (req, res) => {
    const days = Math.max(1, Math.min(365, Number(req.body?.olderThanDays || 30)));
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    await db.run('DELETE FROM notifications WHERE is_read = 1 AND created_at < ?', cutoff);
    await logAdminAction(req, 'PURGE_NOTIFICATIONS', 'system', 'notifications', { olderThanDays: days });
    res.json({ ok: true });
  });

  app.get('/api/admin/audit-logs', requireAdmin, async (_req, res) => {
    const logs = await db
      .all(`
        SELECT id, actor_email, action, resource_type as entity_type, resource_id as entity_id, new_json as after_json, created_at
        FROM control_audit_logs
        ORDER BY created_at DESC
        LIMIT 150
      `)
      .catch(() => []);
    res.json({ logs });
  });
}
