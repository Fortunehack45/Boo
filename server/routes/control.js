import crypto from 'node:crypto';
import { z } from 'zod';
import { generateId, verifyToken } from '../utils/crypto.js';
import { logSecurityEvent } from '../services/securityLogger.js';
import { timingSafeStringEqual } from '../utils/urlSecurity.js';
import {
  DEFAULT_CONTROL_CONFIG,
  controlConfigSchema,
  sduiScreenComponentsSchema,
  featureFlagInputSchema,
  targetingRuleSchema,
  evaluateFeatureFlag,
  mergeConfigWithPlatform,
  recordControlAudit,
  ensureControlDefaults,
  processDueScheduledReleases,
} from '../services/controlPlane.js';

function getAdminEmails() {
  const configured = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set(configured);
}

function isAdminUser(user) {
  if (!user || user.role !== 'admin') return false;
  const allowlist = getAdminEmails();
  if (allowlist.size === 0) return true;
  const email = String(user.email || '').trim().toLowerCase();
  return Boolean(email && allowlist.has(email));
}

function createRequireAdmin(requireAuth, db) {
  return function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
      if (!isAdminUser(req.user)) {
        if (db) {
          void logSecurityEvent(db, {
            eventType: 'ADMIN_ACCESS_DENIED',
            severity: 'high',
            userId: req.user?.id || null,
            req,
            detail: { route: req.originalUrl?.split('?')[0] || '', role: req.user?.role || 'unknown' },
          });
        }
        return res.status(403).json({ error: 'Administrator access required' });
      }
      next();
    });
  };
}

async function getOptionalUserContext(req, db) {
  let user = null;
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (token) {
    const payload = verifyToken(token);
    if (payload?.sub) {
      user = await db.get(
        `SELECT id, email, role, city, kyc_status, is_organization, org_verified, created_at
         FROM users WHERE id = ?`,
        payload.sub
      ).catch(() => null);
    }
  }

  const platform = String(req.query.platform || req.headers['x-boo-platform'] || 'web').toLowerCase();
  const appVersion = String(req.query.appVersion || req.headers['x-boo-app-version'] || '1.0.0');
  const anonId = String(req.query.anonId || req.headers['x-boo-anon-id'] || req.ip || 'anon');

  return {
    userId: user?.id || null,
    anonId,
    role: user?.role || 'guest',
    city: user?.city || '',
    kycStatus: user?.kyc_status || 'unverified',
    isVerified: user?.kyc_status === 'verified' || Boolean(user?.org_verified),
    isOrganization: Boolean(user?.is_organization),
    platform: ['android', 'web', 'ios'].includes(platform) ? platform : 'web',
    appVersion,
    environment: String(req.query.env || 'production'),
  };
}

function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function computeEtag(payload) {
  const hash = crypto.createHash('sha1').update(JSON.stringify(payload)).digest('hex');
  return `"${hash}"`;
}

async function loadSegmentsMap(db) {
  const rows = await db.all('SELECT segment_key, rules_json FROM user_segments').catch(() => []);
  const map = new Map();
  for (const row of rows) {
    map.set(row.segment_key, safeJsonParse(row.rules_json, {}));
  }
  return map;
}

async function getActiveConfigRow(db, environment = 'production') {
  await ensureControlDefaults(db);
  return db.get(
    "SELECT * FROM control_configs WHERE config_key = 'global' AND environment = ? AND platform = 'all'",
    environment
  );
}

function sendWithEtag(req, res, payload) {
  const etag = computeEtag(payload);
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  const incoming = req.headers['if-none-match'];
  if (incoming && incoming === etag) {
    return res.status(304).end();
  }
  return res.json({ ...payload, etag });
}

export function registerControlRoutes(app, db, requireAuth, _options = {}) {
  const requireAdmin = createRequireAdmin(requireAuth, db);

  // Lazy due-schedule processor on public bootstrap reads (throttled to once per 30s in-memory)
  let lastScheduleCheckMs = 0;
  async function maybeProcessDueSchedules() {
    const now = Date.now();
    if (now - lastScheduleCheckMs < 30_000) return;
    lastScheduleCheckMs = now;
    await processDueScheduledReleases(db).catch(() => {});
  }

  // -------------------------------------------------------------------------
  // PUBLIC / CLIENT DELIVERY ENDPOINTS
  // -------------------------------------------------------------------------

  app.get('/api/control/bootstrap', async (req, res) => {
    await maybeProcessDueSchedules();
    const ctx = await getOptionalUserContext(req, db);
    const cfgRow = await getActiveConfigRow(db, ctx.environment);
    const baseCfg = safeJsonParse(cfgRow?.published_json, DEFAULT_CONTROL_CONFIG);
    const mergedConfig = mergeConfigWithPlatform(baseCfg, ctx.platform);

    const [flagRows, segmentMap, screenRows, expRows] = await Promise.all([
      db.all('SELECT * FROM feature_flags ORDER BY flag_key ASC').catch(() => []),
      loadSegmentsMap(db),
      db.all('SELECT screen_key, title, published_components_json, published_revision, published_at FROM ui_screens').catch(() => []),
      db.all("SELECT experiment_key, name, flag_key, variations_json, status FROM control_experiments WHERE status = 'running'").catch(() => []),
    ]);

    const flags = {};
    for (const row of flagRows) {
      flags[row.flag_key] = evaluateFeatureFlag(row, ctx, segmentMap);
    }

    const screens = {};
    for (const s of screenRows) {
      screens[s.screen_key] = {
        screenKey: s.screen_key,
        title: s.title,
        revision: Number(s.published_revision || 1),
        publishedAt: s.published_at || null,
        components: safeJsonParse(s.published_components_json, []),
      };
    }

    const experiments = expRows.map((e) => ({
      key: e.experiment_key,
      name: e.name,
      flagKey: e.flag_key,
      variations: safeJsonParse(e.variations_json, []),
    }));

    return sendWithEtag(req, res, {
      environment: ctx.environment,
      platform: ctx.platform,
      configRevision: Number(cfgRow?.published_revision || 1),
      config: mergedConfig,
      flags,
      screens,
      experiments,
    });
  });

  app.get('/api/control/config', async (req, res) => {
    await maybeProcessDueSchedules();
    const ctx = await getOptionalUserContext(req, db);
    const cfgRow = await getActiveConfigRow(db, ctx.environment);
    const baseCfg = safeJsonParse(cfgRow?.published_json, DEFAULT_CONTROL_CONFIG);
    const mergedConfig = mergeConfigWithPlatform(baseCfg, ctx.platform);
    return sendWithEtag(req, res, {
      revision: Number(cfgRow?.published_revision || 1),
      platform: ctx.platform,
      config: mergedConfig,
    });
  });

  app.get('/api/control/config/:platform', async (req, res) => {
    await maybeProcessDueSchedules();
    const platform = String(req.params.platform || 'web').toLowerCase();
    const environment = String(req.query.env || 'production');
    const cfgRow = await getActiveConfigRow(db, environment);
    const baseCfg = safeJsonParse(cfgRow?.published_json, DEFAULT_CONTROL_CONFIG);
    const mergedConfig = mergeConfigWithPlatform(baseCfg, platform);
    return sendWithEtag(req, res, {
      revision: Number(cfgRow?.published_revision || 1),
      platform,
      config: mergedConfig,
    });
  });

  app.get('/api/control/flags', async (req, res) => {
    const ctx = await getOptionalUserContext(req, db);
    const [flagRows, segmentMap] = await Promise.all([
      db.all('SELECT * FROM feature_flags ORDER BY flag_key ASC').catch(() => []),
      loadSegmentsMap(db),
    ]);
    const flags = {};
    for (const row of flagRows) {
      flags[row.flag_key] = evaluateFeatureFlag(row, ctx, segmentMap);
    }
    return sendWithEtag(req, res, { platform: ctx.platform, flags });
  });

  app.post('/api/control/flags/evaluate', async (req, res) => {
    const ctx = await getOptionalUserContext(req, db);
    const bodyCtx = req.body && typeof req.body === 'object' ? req.body : {};
    const mergedCtx = {
      ...ctx,
      ...(bodyCtx.platform ? { platform: String(bodyCtx.platform).toLowerCase() } : {}),
      ...(bodyCtx.appVersion ? { appVersion: String(bodyCtx.appVersion) } : {}),
      ...(bodyCtx.anonId ? { anonId: String(bodyCtx.anonId) } : {}),
    };
    const requestedKeys = Array.isArray(bodyCtx.keys) ? new Set(bodyCtx.keys.map(String)) : null;

    const [flagRows, segmentMap] = await Promise.all([
      db.all('SELECT * FROM feature_flags ORDER BY flag_key ASC').catch(() => []),
      loadSegmentsMap(db),
    ]);
    const flags = {};
    for (const row of flagRows) {
      if (requestedKeys && !requestedKeys.has(row.flag_key)) continue;
      flags[row.flag_key] = evaluateFeatureFlag(row, mergedCtx, segmentMap);
    }
    return res.json({ flags, context: { platform: mergedCtx.platform, role: mergedCtx.role } });
  });

  app.get('/api/control/ui/:screen', async (req, res) => {
    await maybeProcessDueSchedules();
    await ensureControlDefaults(db);
    const screenKey = String(req.params.screen || 'home').toLowerCase();
    const row = await db.get(
      'SELECT screen_key, title, published_components_json, published_revision, published_at FROM ui_screens WHERE screen_key = ?',
      screenKey
    );
    if (!row) {
      return res.status(404).json({ error: 'UI screen not found' });
    }
    return sendWithEtag(req, res, {
      screenKey: row.screen_key,
      title: row.title,
      revision: Number(row.published_revision || 1),
      publishedAt: row.published_at || null,
      components: safeJsonParse(row.published_components_json, []),
    });
  });

  app.post('/api/control/experiments/:key/track', async (req, res) => {
    const expKey = String(req.params.key || '');
    const rawVariation = String(req.body?.variation || 'control').trim();
    if (
      !/^[a-zA-Z0-9_-]{1,64}$/.test(rawVariation) ||
      rawVariation === '__proto__' ||
      rawVariation === 'constructor' ||
      rawVariation === 'prototype'
    ) {
      return res.status(400).json({ error: 'Invalid variation identifier' });
    }
    const row = await db.get('SELECT id, exposures_json FROM control_experiments WHERE experiment_key = ?', expKey);
    if (!row) {
      return res.status(404).json({ error: 'Experiment not found' });
    }
    const parsedExposures = safeJsonParse(row.exposures_json, {});
    const safeExposures = Object.create(null);
    if (parsedExposures && typeof parsedExposures === 'object' && !Array.isArray(parsedExposures)) {
      for (const [k, v] of Object.entries(parsedExposures)) {
        if (/^[a-zA-Z0-9_-]{1,64}$/.test(k) && k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
          safeExposures[k] = Number(v || 0);
        }
      }
    }
    if (!Object.hasOwn(safeExposures, rawVariation) && Object.keys(safeExposures).length >= 20) {
      return res.status(400).json({ error: 'Maximum variations exceeded for experiment' });
    }
    safeExposures[rawVariation] = Number(safeExposures[rawVariation] || 0) + 1;
    await db.run(
      'UPDATE control_experiments SET exposures_json = ? WHERE id = ?',
      JSON.stringify(safeExposures),
      row.id
    );
    return res.json({ ok: true, exposures: safeExposures });
  });

  // Vercel Cron / scheduler endpoint (supports Bearer CRON_SECRET or authenticated admin)
  app.get('/api/control/cron/publish', async (req, res) => {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = String(req.headers.authorization || '');
    const secretMatch = Boolean(cronSecret && timingSafeStringEqual(authHeader, `Bearer ${cronSecret}`));

    if (!secretMatch) {
      // Fall back to admin JWT check
      return requireAdmin(req, res, async () => {
        const published = await processDueScheduledReleases(db);
        return res.json({ ok: true, published });
      });
    }

    const published = await processDueScheduledReleases(db);
    return res.json({ ok: true, published });
  });

  // -------------------------------------------------------------------------
  // ADMIN CONTROL PLANE ENDPOINTS
  // -------------------------------------------------------------------------

  app.get('/api/admin/control/overview', requireAdmin, async (_req, res) => {
    await ensureControlDefaults(db);
    const [cfg, flags, screens, segments, schedules, experiments, audits] = await Promise.all([
      db.get("SELECT published_revision, status, updated_at, published_at FROM control_configs WHERE config_key = 'global' AND environment = 'production'"),
      db.all('SELECT enabled, kill_switch FROM feature_flags'),
      db.all('SELECT screen_key FROM ui_screens'),
      db.all('SELECT segment_key FROM user_segments'),
      db.all("SELECT status FROM control_scheduled_releases WHERE status = 'scheduled'"),
      db.all("SELECT status FROM control_experiments WHERE status = 'running'"),
      db.all('SELECT id, actor_email, action, resource_type, resource_id, created_at FROM control_audit_logs ORDER BY created_at DESC LIMIT 10'),
    ]);

    const publishedRow = await db.get("SELECT published_json FROM control_configs WHERE config_key = 'global' AND environment = 'production'");
    const pubCfg = safeJsonParse(publishedRow?.published_json, DEFAULT_CONTROL_CONFIG);

    res.json({
      configRevision: Number(cfg?.published_revision || 1),
      configStatus: cfg?.status || 'published',
      maintenanceMode: Boolean(pubCfg?.app?.maintenanceMode),
      forceUpdate: Boolean(pubCfg?.app?.forceUpdate),
      flagsTotal: flags.length,
      flagsEnabled: flags.filter((f) => Boolean(f.enabled) && !Boolean(f.kill_switch)).length,
      killSwitchesActive: flags.filter((f) => Boolean(f.kill_switch)).length,
      screensCount: screens.length,
      segmentsCount: segments.length,
      pendingSchedules: schedules.length,
      runningExperiments: experiments.length,
      recentAudits: audits,
    });
  });

  // Config Management
  app.get('/api/admin/control/config', requireAdmin, async (req, res) => {
    const env = String(req.query.env || 'production');
    const cfg = await getActiveConfigRow(db, env);
    res.json({
      id: cfg.id,
      environment: cfg.environment,
      publishedRevision: Number(cfg.published_revision || 1),
      status: cfg.status,
      draft: safeJsonParse(cfg.draft_json, DEFAULT_CONTROL_CONFIG),
      published: safeJsonParse(cfg.published_json, DEFAULT_CONTROL_CONFIG),
      updatedBy: cfg.updated_by,
      updatedAt: cfg.updated_at,
      publishedAt: cfg.published_at,
    });
  });

  app.put('/api/admin/control/config/draft', requireAdmin, async (req, res) => {
    const env = String(req.query.env || 'production');
    const parsed = controlConfigSchema.safeParse(req.body?.config ?? req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid control configuration' });
    }
    const cfg = await getActiveConfigRow(db, env);
    const now = new Date().toISOString();
    const nextJson = JSON.stringify(parsed.data);

    await db.run(
      `UPDATE control_configs SET draft_json = ?, status = 'draft', updated_by = ?, updated_at = ? WHERE id = ?`,
      nextJson,
      req.user.email || req.user.id,
      now,
      cfg.id
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'CONFIG_DRAFT_SAVED',
      resourceType: 'config',
      resourceId: cfg.id,
      previousValue: safeJsonParse(cfg.draft_json, null),
      newValue: parsed.data,
      ipAddress: req.ip,
    });

    res.json({ ok: true, status: 'draft', draft: parsed.data, updatedAt: now });
  });

  app.post('/api/admin/control/config/publish', requireAdmin, async (req, res) => {
    const env = String(req.query.env || 'production');
    const cfg = await getActiveConfigRow(db, env);
    const summary = String(req.body?.summary || 'Published control configuration').slice(0, 200);
    const payload = req.body?.config ? controlConfigSchema.safeParse(req.body.config) : null;
    if (payload && !payload.success) {
      return res.status(400).json({ error: payload.error.issues[0]?.message || 'Invalid control configuration' });
    }

    const toPublish = payload ? payload.data : safeJsonParse(cfg.draft_json, DEFAULT_CONTROL_CONFIG);
    const nextJson = JSON.stringify(toPublish);
    const nextRev = Number(cfg.published_revision || 1) + 1;
    const now = new Date().toISOString();

    await db.run(
      `UPDATE control_configs
       SET draft_json = ?, published_json = ?, published_revision = ?, status = 'published', updated_by = ?, updated_at = ?, published_at = ?
       WHERE id = ?`,
      nextJson,
      nextJson,
      nextRev,
      req.user.email || req.user.id,
      now,
      now,
      cfg.id
    );

    await db.run(
      `INSERT INTO control_config_revisions (id, config_id, revision, config_json, change_summary, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      generateId(),
      cfg.id,
      nextRev,
      nextJson,
      summary,
      req.user.email || req.user.id,
      now
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'CONFIG_PUBLISHED',
      resourceType: 'config',
      resourceId: cfg.id,
      previousValue: safeJsonParse(cfg.published_json, null),
      newValue: { revision: nextRev, summary, config: toPublish },
      ipAddress: req.ip,
    });

    res.json({ ok: true, revision: nextRev, published: toPublish, publishedAt: now });
  });

  app.post('/api/admin/control/config/rollback', requireAdmin, async (req, res) => {
    const env = String(req.query.env || 'production');
    const targetRevision = Number(req.body?.revision);
    if (!Number.isInteger(targetRevision) || targetRevision < 1) {
      return res.status(400).json({ error: 'Valid target revision number is required' });
    }

    const cfg = await getActiveConfigRow(db, env);
    const revRow = await db.get(
      'SELECT * FROM control_config_revisions WHERE config_id = ? AND revision = ?',
      cfg.id,
      targetRevision
    );
    if (!revRow) {
      return res.status(404).json({ error: 'Revision not found' });
    }

    const nextRev = Number(cfg.published_revision || 1) + 1;
    const now = new Date().toISOString();

    await db.run(
      `UPDATE control_configs
       SET draft_json = ?, published_json = ?, published_revision = ?, status = 'published', updated_by = ?, updated_at = ?, published_at = ?
       WHERE id = ?`,
      revRow.config_json,
      revRow.config_json,
      nextRev,
      req.user.email || req.user.id,
      now,
      now,
      cfg.id
    );

    await db.run(
      `INSERT INTO control_config_revisions (id, config_id, revision, config_json, change_summary, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      generateId(),
      cfg.id,
      nextRev,
      revRow.config_json,
      `Rollback to revision #${targetRevision}`,
      req.user.email || req.user.id,
      now
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'CONFIG_ROLLBACK',
      resourceType: 'config',
      resourceId: cfg.id,
      previousValue: { revision: cfg.published_revision },
      newValue: { revision: nextRev, rolledBackTo: targetRevision },
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      revision: nextRev,
      rolledBackTo: targetRevision,
      published: safeJsonParse(revRow.config_json, DEFAULT_CONTROL_CONFIG),
    });
  });

  app.get('/api/admin/control/config/revisions', requireAdmin, async (req, res) => {
    const env = String(req.query.env || 'production');
    const cfg = await getActiveConfigRow(db, env);
    const rows = await db.all(
      'SELECT id, revision, change_summary, created_by, created_at, config_json FROM control_config_revisions WHERE config_id = ? ORDER BY revision DESC LIMIT 50',
      cfg.id
    );
    res.json({
      revisions: rows.map((r) => ({
        id: r.id,
        revision: Number(r.revision),
        changeSummary: r.change_summary,
        createdBy: r.created_by,
        createdAt: r.created_at,
        config: safeJsonParse(r.config_json, {}),
      })),
    });
  });

  // Feature Flags
  app.get('/api/admin/control/flags', requireAdmin, async (_req, res) => {
    const rows = await db.all('SELECT * FROM feature_flags ORDER BY flag_key ASC');
    res.json({
      flags: rows.map((r) => ({
        id: r.id,
        flagKey: r.flag_key,
        name: r.name,
        description: r.description,
        valueType: r.value_type,
        defaultValue: safeJsonParse(r.default_value_json, false),
        enabled: Boolean(r.enabled),
        rolloutPercentage: Number(r.rollout_percentage ?? 100),
        targeting: safeJsonParse(r.targeting_json, {}),
        killSwitch: Boolean(r.kill_switch),
        startAt: r.start_at,
        expiresAt: r.expires_at,
        updatedBy: r.updated_by,
        updatedAt: r.updated_at,
      })),
    });
  });

  app.post('/api/admin/control/flags', requireAdmin, async (req, res) => {
    const parsed = featureFlagInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid feature flag payload' });
    }
    const data = parsed.data;
    const existing = await db.get('SELECT id FROM feature_flags WHERE flag_key = ?', data.flagKey);
    if (existing) {
      return res.status(409).json({ error: `Feature flag "${data.flagKey}" already exists` });
    }
    const id = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO feature_flags
       (id, flag_key, name, description, value_type, default_value_json, enabled, rollout_percentage, targeting_json, kill_switch, start_at, expires_at, updated_by, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      data.flagKey,
      data.name,
      data.description,
      data.valueType,
      JSON.stringify(data.defaultValue),
      data.enabled ? 1 : 0,
      data.rolloutPercentage,
      JSON.stringify(data.targeting || {}),
      data.killSwitch ? 1 : 0,
      data.startAt || null,
      data.expiresAt || null,
      req.user.email || req.user.id,
      now,
      now
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'FLAG_CREATED',
      resourceType: 'feature_flag',
      resourceId: data.flagKey,
      newValue: data,
      ipAddress: req.ip,
    });

    res.status(201).json({ ok: true, id, flagKey: data.flagKey });
  });

  app.patch('/api/admin/control/flags/:key', requireAdmin, async (req, res) => {
    const flagKey = String(req.params.key || '');
    const existing = await db.get('SELECT * FROM feature_flags WHERE flag_key = ?', flagKey);
    if (!existing) {
      return res.status(404).json({ error: 'Feature flag not found' });
    }
    const mergedInput = {
      flagKey,
      name: req.body.name ?? existing.name,
      description: req.body.description ?? existing.description,
      valueType: req.body.valueType ?? existing.value_type,
      defaultValue: req.body.defaultValue !== undefined ? req.body.defaultValue : safeJsonParse(existing.default_value_json, false),
      enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : Boolean(existing.enabled),
      rolloutPercentage: req.body.rolloutPercentage !== undefined ? Number(req.body.rolloutPercentage) : Number(existing.rollout_percentage),
      targeting: req.body.targeting !== undefined ? req.body.targeting : safeJsonParse(existing.targeting_json, {}),
      killSwitch: req.body.killSwitch !== undefined ? Boolean(req.body.killSwitch) : Boolean(existing.kill_switch),
      startAt: req.body.startAt !== undefined ? req.body.startAt : existing.start_at,
      expiresAt: req.body.expiresAt !== undefined ? req.body.expiresAt : existing.expires_at,
    };
    const parsed = featureFlagInputSchema.safeParse(mergedInput);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid feature flag update' });
    }
    const data = parsed.data;
    const now = new Date().toISOString();
    await db.run(
      `UPDATE feature_flags
       SET name = ?, description = ?, value_type = ?, default_value_json = ?, enabled = ?, rollout_percentage = ?, targeting_json = ?, kill_switch = ?, start_at = ?, expires_at = ?, updated_by = ?, updated_at = ?
       WHERE flag_key = ?`,
      data.name,
      data.description,
      data.valueType,
      JSON.stringify(data.defaultValue),
      data.enabled ? 1 : 0,
      data.rolloutPercentage,
      JSON.stringify(data.targeting || {}),
      data.killSwitch ? 1 : 0,
      data.startAt || null,
      data.expiresAt || null,
      req.user.email || req.user.id,
      now,
      flagKey
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'FLAG_UPDATED',
      resourceType: 'feature_flag',
      resourceId: flagKey,
      previousValue: existing,
      newValue: data,
      ipAddress: req.ip,
    });

    res.json({ ok: true, flagKey, updatedAt: now });
  });

  app.post('/api/admin/control/flags/:key/kill', requireAdmin, async (req, res) => {
    const flagKey = String(req.params.key || '');
    const existing = await db.get('SELECT * FROM feature_flags WHERE flag_key = ?', flagKey);
    if (!existing) {
      return res.status(404).json({ error: 'Feature flag not found' });
    }
    const killSwitch = req.body?.killSwitch !== undefined ? Boolean(req.body.killSwitch) : true;
    const now = new Date().toISOString();
    await db.run(
      'UPDATE feature_flags SET kill_switch = ?, updated_by = ?, updated_at = ? WHERE flag_key = ?',
      killSwitch ? 1 : 0,
      req.user.email || req.user.id,
      now,
      flagKey
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: killSwitch ? 'FLAG_KILL_SWITCH_ENGAGED' : 'FLAG_KILL_SWITCH_RELEASED',
      resourceType: 'feature_flag',
      resourceId: flagKey,
      previousValue: { killSwitch: Boolean(existing.kill_switch) },
      newValue: { killSwitch },
      ipAddress: req.ip,
    });

    res.json({ ok: true, flagKey, killSwitch });
  });

  app.delete('/api/admin/control/flags/:key', requireAdmin, async (req, res) => {
    const flagKey = String(req.params.key || '');
    const existing = await db.get('SELECT * FROM feature_flags WHERE flag_key = ?', flagKey);
    if (!existing) {
      return res.status(404).json({ error: 'Feature flag not found' });
    }
    await db.run('DELETE FROM feature_flags WHERE flag_key = ?', flagKey);
    await recordControlAudit(db, {
      actor: req.user,
      action: 'FLAG_DELETED',
      resourceType: 'feature_flag',
      resourceId: flagKey,
      previousValue: existing,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/control/flags/:key/preview', requireAdmin, async (req, res) => {
    const flagKey = String(req.params.key || '');
    const existing = await db.get('SELECT * FROM feature_flags WHERE flag_key = ?', flagKey);
    if (!existing) {
      return res.status(404).json({ error: 'Feature flag not found' });
    }
    const segmentMap = await loadSegmentsMap(db);
    const sampleCtx = {
      userId: req.body?.userId || null,
      anonId: req.body?.anonId || 'preview-user',
      role: req.body?.role || 'client',
      city: req.body?.city || 'Lagos',
      isVerified: Boolean(req.body?.isVerified),
      platform: req.body?.platform || 'android',
      appVersion: req.body?.appVersion || '1.0.0',
    };
    const result = evaluateFeatureFlag(existing, sampleCtx, segmentMap);
    res.json({ result, context: sampleCtx });
  });

  // User Segments
  const segmentSchema = z.object({
    segmentKey: z.string().regex(/^[a-z0-9_]{2,64}$/, 'Segment key must be lowercase alphanumeric/underscores'),
    name: z.string().min(2).max(100),
    description: z.string().max(300).optional().default(''),
    rules: targetingRuleSchema,
  });

  app.get('/api/admin/control/segments', requireAdmin, async (_req, res) => {
    const rows = await db.all('SELECT * FROM user_segments ORDER BY segment_key ASC');
    res.json({
      segments: rows.map((r) => ({
        id: r.id,
        segmentKey: r.segment_key,
        name: r.name,
        description: r.description,
        rules: safeJsonParse(r.rules_json, {}),
        createdBy: r.created_by,
        updatedAt: r.updated_at,
      })),
    });
  });

  app.post('/api/admin/control/segments', requireAdmin, async (req, res) => {
    const parsed = segmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid segment payload' });
    }
    const d = parsed.data;
    const exists = await db.get('SELECT id FROM user_segments WHERE segment_key = ?', d.segmentKey);
    if (exists) {
      return res.status(409).json({ error: 'Segment key already exists' });
    }
    const id = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO user_segments (id, segment_key, name, description, rules_json, created_by, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      d.segmentKey,
      d.name,
      d.description,
      JSON.stringify(d.rules),
      req.user.email || req.user.id,
      now,
      now
    );
    await recordControlAudit(db, {
      actor: req.user,
      action: 'SEGMENT_CREATED',
      resourceType: 'user_segment',
      resourceId: d.segmentKey,
      newValue: d,
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id, segmentKey: d.segmentKey });
  });

  app.patch('/api/admin/control/segments/:key', requireAdmin, async (req, res) => {
    const key = String(req.params.key || '');
    const existing = await db.get('SELECT * FROM user_segments WHERE segment_key = ?', key);
    if (!existing) return res.status(404).json({ error: 'Segment not found' });
    const parsed = segmentSchema.safeParse({
      segmentKey: key,
      name: req.body.name ?? existing.name,
      description: req.body.description ?? existing.description,
      rules: req.body.rules ?? safeJsonParse(existing.rules_json, {}),
    });
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid segment update' });
    }
    const d = parsed.data;
    const now = new Date().toISOString();
    await db.run(
      'UPDATE user_segments SET name = ?, description = ?, rules_json = ?, updated_at = ? WHERE segment_key = ?',
      d.name,
      d.description,
      JSON.stringify(d.rules),
      now,
      key
    );
    await recordControlAudit(db, {
      actor: req.user,
      action: 'SEGMENT_UPDATED',
      resourceType: 'user_segment',
      resourceId: key,
      previousValue: existing,
      newValue: d,
      ipAddress: req.ip,
    });
    res.json({ ok: true, segmentKey: key });
  });

  app.delete('/api/admin/control/segments/:key', requireAdmin, async (req, res) => {
    const key = String(req.params.key || '');
    const existing = await db.get('SELECT * FROM user_segments WHERE segment_key = ?', key);
    if (!existing) return res.status(404).json({ error: 'Segment not found' });
    await db.run('DELETE FROM user_segments WHERE segment_key = ?', key);
    await recordControlAudit(db, {
      actor: req.user,
      action: 'SEGMENT_DELETED',
      resourceType: 'user_segment',
      resourceId: key,
      previousValue: existing,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  // Server-Driven UI Screens
  app.get('/api/admin/control/ui', requireAdmin, async (_req, res) => {
    await ensureControlDefaults(db);
    const rows = await db.all('SELECT * FROM ui_screens ORDER BY screen_key ASC');
    res.json({
      screens: rows.map((r) => ({
        id: r.id,
        screenKey: r.screen_key,
        title: r.title,
        publishedRevision: Number(r.published_revision || 1),
        draftComponents: safeJsonParse(r.draft_components_json, []),
        publishedComponents: safeJsonParse(r.published_components_json, []),
        updatedBy: r.updated_by,
        updatedAt: r.updated_at,
        publishedAt: r.published_at,
      })),
    });
  });

  app.get('/api/admin/control/ui/:screen', requireAdmin, async (req, res) => {
    await ensureControlDefaults(db);
    const screenKey = String(req.params.screen || 'home').toLowerCase();
    const r = await db.get('SELECT * FROM ui_screens WHERE screen_key = ?', screenKey);
    if (!r) return res.status(404).json({ error: 'UI screen not found' });
    const revisions = await db.all(
      'SELECT id, revision, created_by, created_at, components_json FROM ui_screen_revisions WHERE screen_id = ? ORDER BY revision DESC LIMIT 30',
      r.id
    );
    res.json({
      id: r.id,
      screenKey: r.screen_key,
      title: r.title,
      publishedRevision: Number(r.published_revision || 1),
      draftComponents: safeJsonParse(r.draft_components_json, []),
      publishedComponents: safeJsonParse(r.published_components_json, []),
      revisions: revisions.map((rev) => ({
        id: rev.id,
        revision: Number(rev.revision),
        createdBy: rev.created_by,
        createdAt: rev.created_at,
        components: safeJsonParse(rev.components_json, []),
      })),
    });
  });

  app.put('/api/admin/control/ui/:screen/draft', requireAdmin, async (req, res) => {
    await ensureControlDefaults(db);
    const screenKey = String(req.params.screen || '').toLowerCase();
    if (!/^[a-z0-9_-]{2,48}$/.test(screenKey)) {
      return res.status(400).json({ error: 'Invalid screen key' });
    }
    const parsed = sduiScreenComponentsSchema.safeParse(req.body?.components ?? []);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid SDUI component tree' });
    }
    const title = String(req.body?.title || `${screenKey} Surface`).slice(0, 80);
    const now = new Date().toISOString();
    const json = JSON.stringify(parsed.data);

    let existing = await db.get('SELECT * FROM ui_screens WHERE screen_key = ?', screenKey);
    if (!existing) {
      const sid = generateId();
      await db.run(
        `INSERT INTO ui_screens (id, screen_key, title, draft_components_json, published_components_json, published_revision, updated_by, updated_at, published_at)
         VALUES (?, ?, ?, ?, '[]', 0, ?, ?, NULL)`,
        sid,
        screenKey,
        title,
        json,
        req.user.email || req.user.id,
        now
      );
      existing = { id: sid };
    } else {
      await db.run(
        `UPDATE ui_screens SET title = ?, draft_components_json = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
        title,
        json,
        req.user.email || req.user.id,
        now,
        existing.id
      );
    }

    await recordControlAudit(db, {
      actor: req.user,
      action: 'UI_DRAFT_SAVED',
      resourceType: 'ui_screen',
      resourceId: screenKey,
      newValue: { title, componentsCount: parsed.data.length },
      ipAddress: req.ip,
    });

    res.json({ ok: true, screenKey, title, draftComponents: parsed.data, updatedAt: now });
  });

  app.post('/api/admin/control/ui/:screen/publish', requireAdmin, async (req, res) => {
    const screenKey = String(req.params.screen || '').toLowerCase();
    const scr = await db.get('SELECT * FROM ui_screens WHERE screen_key = ?', screenKey);
    if (!scr) return res.status(404).json({ error: 'UI screen not found' });

    let components = safeJsonParse(scr.draft_components_json, []);
    if (req.body?.components !== undefined) {
      const parsed = sduiScreenComponentsSchema.safeParse(req.body.components);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid SDUI component tree' });
      }
      components = parsed.data;
    }

    const json = JSON.stringify(components);
    const nextRev = Number(scr.published_revision || 0) + 1;
    const now = new Date().toISOString();

    await db.run(
      `UPDATE ui_screens
       SET draft_components_json = ?, published_components_json = ?, published_revision = ?, updated_by = ?, updated_at = ?, published_at = ?
       WHERE id = ?`,
      json,
      json,
      nextRev,
      req.user.email || req.user.id,
      now,
      now,
      scr.id
    );

    await db.run(
      `INSERT INTO ui_screen_revisions (id, screen_id, revision, components_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      generateId(),
      scr.id,
      nextRev,
      json,
      req.user.email || req.user.id,
      now
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'UI_PUBLISHED',
      resourceType: 'ui_screen',
      resourceId: screenKey,
      newValue: { revision: nextRev, componentsCount: components.length },
      ipAddress: req.ip,
    });

    res.json({ ok: true, screenKey, revision: nextRev, publishedComponents: components, publishedAt: now });
  });

  app.post('/api/admin/control/ui/:screen/rollback', requireAdmin, async (req, res) => {
    const screenKey = String(req.params.screen || '').toLowerCase();
    const targetRev = Number(req.body?.revision);
    const scr = await db.get('SELECT * FROM ui_screens WHERE screen_key = ?', screenKey);
    if (!scr) return res.status(404).json({ error: 'UI screen not found' });

    const revRow = await db.get(
      'SELECT * FROM ui_screen_revisions WHERE screen_id = ? AND revision = ?',
      scr.id,
      targetRev
    );
    if (!revRow) return res.status(404).json({ error: 'UI screen revision not found' });

    const nextRev = Number(scr.published_revision || 0) + 1;
    const now = new Date().toISOString();

    await db.run(
      `UPDATE ui_screens
       SET draft_components_json = ?, published_components_json = ?, published_revision = ?, updated_by = ?, updated_at = ?, published_at = ?
       WHERE id = ?`,
      revRow.components_json,
      revRow.components_json,
      nextRev,
      req.user.email || req.user.id,
      now,
      now,
      scr.id
    );
    await db.run(
      `INSERT INTO ui_screen_revisions (id, screen_id, revision, components_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      generateId(),
      scr.id,
      nextRev,
      revRow.components_json,
      req.user.email || req.user.id,
      now
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'UI_ROLLBACK',
      resourceType: 'ui_screen',
      resourceId: screenKey,
      newValue: { revision: nextRev, rolledBackTo: targetRev },
      ipAddress: req.ip,
    });

    res.json({ ok: true, screenKey, revision: nextRev, publishedComponents: safeJsonParse(revRow.components_json, []) });
  });

  // Scheduled Releases
  app.get('/api/admin/control/schedules', requireAdmin, async (_req, res) => {
    const rows = await db.all('SELECT * FROM control_scheduled_releases ORDER BY publish_at DESC LIMIT 50');
    res.json({
      schedules: rows.map((r) => ({
        id: r.id,
        resourceType: r.resource_type,
        resourceId: r.resource_id,
        payload: safeJsonParse(r.payload_json, {}),
        publishAt: r.publish_at,
        expiresAt: r.expires_at,
        status: r.status,
        createdBy: r.created_by,
        createdAt: r.created_at,
        executedAt: r.executed_at,
      })),
    });
  });

  app.post('/api/admin/control/schedules', requireAdmin, async (req, res) => {
    const schema = z.object({
      resourceType: z.enum(['config', 'ui_screen']),
      resourceId: z.string().min(1).optional(),
      payload: z.any(),
      publishAt: z.string().min(10),
      expiresAt: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid schedule payload' });
    }
    const d = parsed.data;
    const publishDate = new Date(d.publishAt);
    if (Number.isNaN(publishDate.getTime())) {
      return res.status(400).json({ error: 'Invalid publishAt timestamp' });
    }

    let resourceId = d.resourceId;
    if (d.resourceType === 'config') {
      const cfg = await getActiveConfigRow(db, 'production');
      resourceId = cfg.id;
      const validCfg = controlConfigSchema.safeParse(d.payload);
      if (!validCfg.success) {
        return res.status(400).json({ error: validCfg.error.issues[0]?.message || 'Invalid config payload' });
      }
    } else if (d.resourceType === 'ui_screen') {
      const validUi = sduiScreenComponentsSchema.safeParse(d.payload);
      if (!validUi.success) {
        return res.status(400).json({ error: validUi.error.issues[0]?.message || 'Invalid UI components payload' });
      }
      if (!resourceId) {
        const home = await db.get("SELECT id FROM ui_screens WHERE screen_key = 'home'");
        resourceId = home?.id || '';
      }
    }

    const id = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO control_scheduled_releases (id, resource_type, resource_id, payload_json, publish_at, expires_at, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
      id,
      d.resourceType,
      resourceId,
      JSON.stringify(d.payload),
      publishDate.toISOString(),
      d.expiresAt ? new Date(d.expiresAt).toISOString() : null,
      req.user.email || req.user.id,
      now
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'SCHEDULE_CREATED',
      resourceType: d.resourceType,
      resourceId,
      newValue: { scheduleId: id, publishAt: publishDate.toISOString() },
      ipAddress: req.ip,
    });

    res.status(201).json({ ok: true, id, publishAt: publishDate.toISOString() });
  });

  app.post('/api/admin/control/schedules/:id/cancel', requireAdmin, async (req, res) => {
    const id = String(req.params.id || '');
    const row = await db.get('SELECT * FROM control_scheduled_releases WHERE id = ?', id);
    if (!row) return res.status(404).json({ error: 'Schedule not found' });
    await db.run("UPDATE control_scheduled_releases SET status = 'cancelled' WHERE id = ?", id);
    await recordControlAudit(db, {
      actor: req.user,
      action: 'SCHEDULE_CANCELLED',
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      previousValue: { status: row.status },
      newValue: { status: 'cancelled' },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/control/schedules/run-due', requireAdmin, async (_req, res) => {
    const published = await processDueScheduledReleases(db);
    res.json({ ok: true, published });
  });

  // Experiments (A/B)
  app.get('/api/admin/control/experiments', requireAdmin, async (_req, res) => {
    const rows = await db.all('SELECT * FROM control_experiments ORDER BY created_at DESC');
    res.json({
      experiments: rows.map((r) => ({
        id: r.id,
        experimentKey: r.experiment_key,
        name: r.name,
        flagKey: r.flag_key,
        variations: safeJsonParse(r.variations_json, []),
        status: r.status,
        startAt: r.start_at,
        endAt: r.end_at,
        exposures: safeJsonParse(r.exposures_json, {}),
        createdBy: r.created_by,
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/admin/control/experiments', requireAdmin, async (req, res) => {
    const schema = z.object({
      experimentKey: z.string().regex(/^[a-z0-9_]{2,64}$/),
      name: z.string().min(2).max(120),
      flagKey: z.string().min(2).max(80),
      variations: z.array(z.object({
        key: z.string().min(1).max(40),
        weight: z.number().min(0).max(100),
      })).min(2).max(6),
      status: z.enum(['draft', 'running', 'paused', 'completed']).optional().default('draft'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid experiment payload' });
    }
    const d = parsed.data;
    const exists = await db.get('SELECT id FROM control_experiments WHERE experiment_key = ?', d.experimentKey);
    if (exists) return res.status(409).json({ error: 'Experiment key already exists' });

    const id = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO control_experiments (id, experiment_key, name, flag_key, variations_json, status, exposures_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '{}', ?, ?)`,
      id,
      d.experimentKey,
      d.name,
      d.flagKey,
      JSON.stringify(d.variations),
      d.status,
      req.user.email || req.user.id,
      now
    );

    await recordControlAudit(db, {
      actor: req.user,
      action: 'EXPERIMENT_CREATED',
      resourceType: 'experiment',
      resourceId: d.experimentKey,
      newValue: d,
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id, experimentKey: d.experimentKey });
  });

  app.patch('/api/admin/control/experiments/:key', requireAdmin, async (req, res) => {
    const key = String(req.params.key || '');
    const existing = await db.get('SELECT * FROM control_experiments WHERE experiment_key = ?', key);
    if (!existing) return res.status(404).json({ error: 'Experiment not found' });

    const nextStatus = req.body?.status ?? existing.status;
    if (!['draft', 'running', 'paused', 'completed'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid experiment status' });
    }
    await db.run('UPDATE control_experiments SET status = ? WHERE experiment_key = ?', nextStatus, key);
    await recordControlAudit(db, {
      actor: req.user,
      action: 'EXPERIMENT_STATUS_UPDATED',
      resourceType: 'experiment',
      resourceId: key,
      previousValue: { status: existing.status },
      newValue: { status: nextStatus },
      ipAddress: req.ip,
    });
    res.json({ ok: true, experimentKey: key, status: nextStatus });
  });

  // Audit Logs
  app.get('/api/admin/control/audit-logs', requireAdmin, async (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));
    const rows = await db.all(
      'SELECT * FROM control_audit_logs ORDER BY created_at DESC LIMIT ?',
      limit
    );
    res.json({
      logs: rows.map((r) => ({
        id: r.id,
        actorId: r.actor_id,
        actorEmail: r.actor_email,
        action: r.action,
        resourceType: r.resource_type,
        resourceId: r.resource_id,
        previousValue: safeJsonParse(r.previous_json, null),
        newValue: safeJsonParse(r.new_json, null),
        ipAddress: r.ip_address,
        createdAt: r.created_at,
      })),
    });
  });
}
