import crypto from 'crypto';
import { z } from 'zod';
import { generateId } from '../utils/crypto.js';

export const ALLOWED_SDUI_TYPES = [
  'banner',
  'announcement',
  'section',
  'card',
  'carousel',
  'list',
  'image',
  'text',
  'button',
  'divider',
  'spacer',
  'empty_state',
  'promo',
  'profile_info',
  'feature_entry',
];

export const DEFAULT_CONTROL_CONFIG = {
  schemaVersion: 1,
  app: {
    maintenanceMode: false,
    maintenanceMessage: 'Boo is undergoing brief scheduled maintenance. Please check back shortly.',
    minimumVersion: '1.0.0',
    recommendedVersion: '1.0.0',
    forceUpdate: false,
    announcementVisible: false,
    announcementText: '',
    registrationEnabled: true,
    loginEnabled: true,
    globalNotice: '',
  },
  ui: {
    showHomepageBanner: false,
    homepageBannerTitle: 'Welcome to Boo',
    homepageBannerSubtitle: 'Real people. Verified connections.',
    homepageBannerCtaLabel: '',
    homepageBannerCtaTarget: '',
    navigationOrder: ['home', 'reels', 'search', 'notifications', 'messages'],
    hiddenNavItems: [],
    emptyFeedTitle: 'No posts yet',
    emptyFeedSubtitle: 'Share the first post with the community.',
    accentColor: '#10B981',
  },
  behavior: {
    feedPageSize: 40,
    onboardingStyle: 'standard',
    enableReelsAutoplay: true,
    pollRefreshMs: 60000,
  },
  platforms: {
    android: {},
    web: {},
    ios: {},
  },
};

export const controlConfigSchema = z.object({
  schemaVersion: z.number().int().min(1).default(1),
  app: z.object({
    maintenanceMode: z.boolean().default(false),
    maintenanceMessage: z.string().max(400).default(''),
    minimumVersion: z.string().max(24).default('1.0.0'),
    recommendedVersion: z.string().max(24).default('1.0.0'),
    forceUpdate: z.boolean().default(false),
    announcementVisible: z.boolean().default(false),
    announcementText: z.string().max(280).default(''),
    registrationEnabled: z.boolean().default(true),
    loginEnabled: z.boolean().default(true),
    globalNotice: z.string().max(320).default(''),
  }),
  ui: z.object({
    showHomepageBanner: z.boolean().default(false),
    homepageBannerTitle: z.string().max(120).default('Welcome to Boo'),
    homepageBannerSubtitle: z.string().max(240).default(''),
    homepageBannerCtaLabel: z.string().max(40).default(''),
    homepageBannerCtaTarget: z.string().max(120).default(''),
    navigationOrder: z.array(z.string().max(32)).max(10).default(['home', 'reels', 'search', 'notifications', 'messages']),
    hiddenNavItems: z.array(z.string().max(32)).max(10).default([]),
    emptyFeedTitle: z.string().max(80).default('No posts yet'),
    emptyFeedSubtitle: z.string().max(160).default('Share the first post with the community.'),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#10B981'),
  }),
  behavior: z.object({
    feedPageSize: z.number().int().min(10).max(100).default(40),
    onboardingStyle: z.enum(['standard', 'compact', 'guided']).default('standard'),
    enableReelsAutoplay: z.boolean().default(true),
    pollRefreshMs: z.number().int().min(15000).max(300000).default(60000),
  }),
  platforms: z
    .object({
      android: z.record(z.string(), z.any()).optional().default({}),
      web: z.record(z.string(), z.any()).optional().default({}),
      ios: z.record(z.string(), z.any()).optional().default({}),
    })
    .optional()
    .default({ android: {}, web: {}, ios: {} }),
});

const safeString = (max = 500) =>
  z
    .string()
    .max(max)
    .refine((v) => !/<script\b|javascript:/i.test(v), 'Unsafe script content is not allowed.');

export const sduiComponentSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  type: z.enum([
    'banner',
    'announcement',
    'section',
    'card',
    'carousel',
    'list',
    'image',
    'text',
    'button',
    'divider',
    'spacer',
    'empty_state',
    'promo',
    'profile_info',
    'feature_entry',
  ]),
  visible: z.boolean().default(true),
  featureFlag: z.string().max(64).optional().default(''),
  platforms: z.array(z.enum(['all', 'android', 'web', 'ios'])).default(['all']),
  props: z
    .object({
      title: safeString(160).optional(),
      subtitle: safeString(320).optional(),
      body: safeString(800).optional(),
      label: safeString(60).optional(),
      imageUrl: safeString(600).optional(),
      actionTab: safeString(40).optional(),
      actionUrl: safeString(400).optional(),
      tone: z.enum(['default', 'emerald', 'amber', 'subtle']).optional(),
      height: z.number().int().min(4).max(80).optional(),
      items: z
        .array(
          z.object({
            id: z.string().max(64).optional(),
            title: safeString(120),
            subtitle: safeString(200).optional(),
            imageUrl: safeString(600).optional(),
            actionTab: safeString(40).optional(),
          })
        )
        .max(12)
        .optional(),
    })
    .default({}),
});

export const sduiScreenComponentsSchema = z.array(sduiComponentSchema).max(30);

export const targetingRuleSchema = z.object({
  operator: z.enum(['AND', 'OR']).default('AND'),
  negate: z.boolean().optional().default(false),
  platforms: z.array(z.enum(['all', 'android', 'web', 'ios'])).optional().default([]),
  userIds: z.array(z.string().max(64)).max(200).optional().default([]),
  segmentKeys: z.array(z.string().max(64)).max(20).optional().default([]),
  conditions: z
    .array(
      z.object({
        field: z.enum(['userId', 'platform', 'appVersion', 'accountAgeDays', 'kycStatus', 'role', 'city']),
        op: z.enum(['eq', 'neq', 'gt', 'lt', 'contains', 'in']),
        value: z.union([z.string().max(200), z.number(), z.array(z.string().max(100)).max(50)]),
      })
    )
    .max(20)
    .optional()
    .default([]),
});

export const featureFlagInputSchema = z.object({
  flagKey: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_]+$/, 'Flag key must use lowercase letters, numbers, and underscores.'),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(280).optional().default(''),
  valueType: z.enum(['boolean', 'string', 'number', 'json']).default('boolean'),
  defaultValue: z.any().default(false),
  enabled: z.boolean().default(false),
  killSwitch: z.boolean().default(false),
  rolloutPercentage: z.number().int().min(0).max(100).default(100),
  targeting: targetingRuleSchema.optional().default({ operator: 'AND', negate: false, platforms: [], userIds: [], segmentKeys: [], conditions: [] }),
  startAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
});

export function computeRolloutBucket(flagKey, subjectId) {
  const hash = crypto.createHash('sha256').update(`${flagKey}:${subjectId || 'anon'}`).digest();
  return hash.readUInt32BE(0) % 100;
}

function evalCondition(cond, ctx) {
  const rawField = ctx[cond.field];
  const val = cond.value;
  if (cond.op === 'eq') return String(rawField ?? '') === String(val);
  if (cond.op === 'neq') return String(rawField ?? '') !== String(val);
  if (cond.op === 'gt') return Number(rawField ?? 0) > Number(val);
  if (cond.op === 'lt') return Number(rawField ?? 0) < Number(val);
  if (cond.op === 'contains') return String(rawField ?? '').toLowerCase().includes(String(val).toLowerCase());
  if (cond.op === 'in') {
    const arr = Array.isArray(val) ? val : String(val).split(',').map((s) => s.trim());
    return arr.includes(String(rawField ?? ''));
  }
  return false;
}

export function evaluateTargeting(ruleObj, ctx, segmentMap = new Map()) {
  if (!ruleObj || typeof ruleObj !== 'object') return true;
  const checks = [];

  if (Array.isArray(ruleObj.platforms) && ruleObj.platforms.length > 0 && !ruleObj.platforms.includes('all')) {
    checks.push(ruleObj.platforms.includes(ctx.platform || 'web'));
  }
  if (Array.isArray(ruleObj.userIds) && ruleObj.userIds.length > 0) {
    checks.push(Boolean(ctx.userId && ruleObj.userIds.includes(ctx.userId)));
  }
  if (Array.isArray(ruleObj.segmentKeys) && ruleObj.segmentKeys.length > 0) {
    const segResults = ruleObj.segmentKeys.map((k) => {
      const segRule = segmentMap.get(k);
      return segRule ? evaluateTargeting(segRule, ctx, segmentMap) : false;
    });
    checks.push(segResults.some(Boolean));
  }
  if (Array.isArray(ruleObj.conditions) && ruleObj.conditions.length > 0) {
    for (const c of ruleObj.conditions) {
      checks.push(evalCondition(c, ctx));
    }
  }

  if (checks.length === 0) return true;
  const matched = ruleObj.operator === 'OR' ? checks.some(Boolean) : checks.every(Boolean);
  return ruleObj.negate ? !matched : matched;
}

export function evaluateFeatureFlag(flagRow, ctx, segmentMap = new Map()) {
  let defaultVal = false;
  try {
    defaultVal = JSON.parse(flagRow.default_value_json ?? 'false');
  } catch {
    defaultVal = false;
  }

  if (Boolean(flagRow.kill_switch) || !Boolean(flagRow.enabled)) {
    return { key: flagRow.flag_key, value: defaultVal, enabled: false, reason: flagRow.kill_switch ? 'kill_switch' : 'disabled' };
  }

  const nowMs = Date.now();
  if (flagRow.start_at && new Date(flagRow.start_at).getTime() > nowMs) {
    return { key: flagRow.flag_key, value: defaultVal, enabled: false, reason: 'not_started' };
  }
  if (flagRow.expires_at && new Date(flagRow.expires_at).getTime() <= nowMs) {
    return { key: flagRow.flag_key, value: defaultVal, enabled: false, reason: 'expired' };
  }

  let targeting = {};
  try {
    targeting = JSON.parse(flagRow.targeting_json || '{}');
  } catch {
    targeting = {};
  }

  if (!evaluateTargeting(targeting, ctx, segmentMap)) {
    return { key: flagRow.flag_key, value: defaultVal, enabled: false, reason: 'targeting_mismatch' };
  }

  const pct = Math.max(0, Math.min(100, Number(flagRow.rollout_percentage ?? 100)));
  if (pct < 100) {
    const bucket = computeRolloutBucket(flagRow.flag_key, ctx.userId || ctx.anonId || 'anon');
    if (bucket >= pct) {
      return { key: flagRow.flag_key, value: defaultVal, enabled: false, reason: 'rollout_holdout' };
    }
  }

  const resolvedValue = flagRow.value_type === 'boolean' ? true : defaultVal;
  return { key: flagRow.flag_key, value: resolvedValue, enabled: true, reason: 'matched' };
}

export function mergeConfigWithPlatform(configObj, platform) {
  const base = structuredClone(configObj || DEFAULT_CONTROL_CONFIG);
  const ov = base.platforms?.[platform];
  if (ov && typeof ov === 'object') {
    if (ov.app && typeof ov.app === 'object') base.app = { ...base.app, ...ov.app };
    if (ov.ui && typeof ov.ui === 'object') base.ui = { ...base.ui, ...ov.ui };
    if (ov.behavior && typeof ov.behavior === 'object') base.behavior = { ...base.behavior, ...ov.behavior };
  }
  return base;
}

export async function recordControlAudit(db, { actor, action, resourceType, resourceId = '', previousValue = null, newValue = null, ipAddress = '' }) {
  try {
    await db.run(
      `INSERT INTO control_audit_logs (id, actor_id, actor_email, action, resource_type, resource_id, previous_json, new_json, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      generateId(),
      actor?.id || null,
      String(actor?.email || ''),
      action,
      resourceType,
      String(resourceId || ''),
      previousValue !== null ? JSON.stringify(previousValue) : null,
      newValue !== null ? JSON.stringify(newValue) : null,
      String(ipAddress || '').slice(0, 64),
      new Date().toISOString()
    );
  } catch {
    // Audit logging should never crash a read path
  }
}

export async function ensureControlDefaults(db) {
  const existingCfg = await db.get(
    "SELECT id FROM control_configs WHERE config_key = 'global' AND environment = 'production' AND platform = 'all'"
  ).catch(() => null);

  if (!existingCfg) {
    const id = generateId();
    const now = new Date().toISOString();
    const json = JSON.stringify(DEFAULT_CONTROL_CONFIG);
    await db.run(
      `INSERT INTO control_configs (id, config_key, environment, platform, draft_json, published_json, published_revision, status, updated_by, updated_at, published_at)
       VALUES (?, 'global', 'production', 'all', ?, ?, 1, 'published', 'system', ?, ?)`,
      id,
      json,
      json,
      now,
      now
    );
    await db.run(
      `INSERT INTO control_config_revisions (id, config_id, revision, config_json, change_summary, created_by, created_at)
       VALUES (?, ?, 1, ?, 'Initial default control configuration', 'system', ?)`,
      generateId(),
      id,
      json,
      now
    );
  }

  const existingHome = await db.get("SELECT id FROM ui_screens WHERE screen_key = 'home'").catch(() => null);
  if (!existingHome) {
    const sid = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO ui_screens (id, screen_key, title, draft_components_json, published_components_json, published_revision, updated_by, updated_at, published_at)
       VALUES (?, 'home', 'Home Feed Surface', '[]', '[]', 1, 'system', ?, ?)`,
      sid,
      now,
      now
    );
  }
}

export async function processDueScheduledReleases(db) {
  const nowIso = new Date().toISOString();
  const due = await db.all(
    "SELECT * FROM control_scheduled_releases WHERE status = 'scheduled' AND publish_at <= ? ORDER BY publish_at ASC LIMIT 20",
    nowIso
  ).catch(() => []);

  let publishedCount = 0;
  for (const rel of due) {
    try {
      if (rel.resource_type === 'config') {
        const cfg = await db.get('SELECT * FROM control_configs WHERE id = ?', rel.resource_id);
        if (cfg) {
          const nextRev = Number(cfg.published_revision || 1) + 1;
          await db.run(
            `UPDATE control_configs SET published_json = ?, draft_json = ?, published_revision = ?, status = 'published', published_at = ?, updated_at = ? WHERE id = ?`,
            rel.payload_json,
            rel.payload_json,
            nextRev,
            nowIso,
            nowIso,
            cfg.id
          );
          await db.run(
            `INSERT INTO control_config_revisions (id, config_id, revision, config_json, change_summary, created_by, created_at)
             VALUES (?, ?, ?, ?, 'Scheduled release published', ?, ?)`,
            generateId(),
            cfg.id,
            nextRev,
            rel.payload_json,
            rel.created_by || 'scheduler',
            nowIso
          );
        }
      } else if (rel.resource_type === 'ui_screen') {
        const scr = await db.get('SELECT * FROM ui_screens WHERE id = ?', rel.resource_id);
        if (scr) {
          const nextRev = Number(scr.published_revision || 1) + 1;
          await db.run(
            `UPDATE ui_screens SET published_components_json = ?, draft_components_json = ?, published_revision = ?, published_at = ?, updated_at = ? WHERE id = ?`,
            rel.payload_json,
            rel.payload_json,
            nextRev,
            nowIso,
            nowIso,
            scr.id
          );
          await db.run(
            `INSERT INTO ui_screen_revisions (id, screen_id, revision, components_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            generateId(),
            scr.id,
            nextRev,
            rel.payload_json,
            rel.created_by || 'scheduler',
            nowIso
          );
        }
      }
      await db.run(
        "UPDATE control_scheduled_releases SET status = 'published', executed_at = ? WHERE id = ?",
        nowIso,
        rel.id
      );
      await recordControlAudit(db, {
        actor: { id: rel.created_by || null, email: 'scheduler@boo.ng' },
        action: 'SCHEDULED_PUBLISH',
        resourceType: rel.resource_type,
        resourceId: rel.resource_id,
        newValue: { scheduleId: rel.id },
      });
      publishedCount += 1;
    } catch {
      await db.run("UPDATE control_scheduled_releases SET status = 'failed' WHERE id = ?", rel.id).catch(() => {});
    }
  }
  return publishedCount;
}
