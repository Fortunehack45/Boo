import crypto from 'node:crypto';
import { z } from 'zod';
import { generateId, verifySecret } from '../utils/crypto.js';
import { logSecurityEvent } from '../services/securityLogger.js';
import {
  sanitizePublicOrigin,
  timingSafeStringEqual,
  validateOutboundUrl,
  validateSafeBrowserUrl,
} from '../utils/urlSecurity.js';
import {
  buildBooPlatformContext,
  encryptApiKey,
  invokeAiAgent,
} from '../services/aiAgentService.js';

const ALLOWED_OAUTH_SCOPES = new Set(['profile:read', 'posts:read', 'posts:write']);

function parseValidatedScopes(rawScope) {
  const list = Array.from(
    new Set(
      String(rawScope || '')
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  if (list.length === 0) {
    return { ok: false, list: [], normalized: '', invalid: ['(empty)'] };
  }
  const invalid = list.filter((s) => !ALLOWED_OAUTH_SCOPES.has(s));
  return {
    ok: invalid.length === 0,
    list,
    normalized: list.join(' '),
    invalid,
  };
}

function formatV1Post(row, req, isProd) {
  const origin = sanitizePublicOrigin(req, { isProd });
  let rawMedia = [];
  if (row.media_items && typeof row.media_items === 'string') {
    try {
      const parsed = JSON.parse(row.media_items);
      if (Array.isArray(parsed)) rawMedia = parsed;
    } catch {
      rawMedia = [];
    }
  }
  if (rawMedia.length === 0 && row.media_url) {
    rawMedia = [
      {
        type: String(row.media_url).startsWith('data:video/') ? 'video' : 'image',
        url: row.media_url,
      },
    ];
  }
  const media_items = rawMedia
    .filter((m) => m && typeof m.url === 'string' && m.url.trim())
    .map((m, idx) => {
      const url = m.url.startsWith('data:') && m.url.length > 2048
        ? `${origin}/api/media/post/${encodeURIComponent(row.id)}/${idx}`
        : m.url;
      return {
        type: m.type === 'video' ? 'video' : 'image',
        url,
      };
    });
  const photoCount = media_items.filter((m) => m.type === 'image').length;
  const videoCount = media_items.filter((m) => m.type === 'video').length;
  return {
    id: row.id,
    author_id: row.author_id,
    author_username: row.author_username,
    author_alias: row.author_alias,
    author_is_ai: Boolean(row.author_is_ai),
    content: row.content || '',
    post_type: row.post_type || 'POST',
    location_tag: row.location_tag || '',
    views_count: Number(row.views_count || 0),
    created_at: row.created_at,
    media_items,
    media_count: media_items.length,
    has_image: photoCount > 0,
    has_video: videoCount > 0,
  };
}

function sha256(val) {
  return crypto.createHash('sha256').update(String(val)).digest('hex');
}

function randomToken(prefix, bytes = 24) {
  return `${prefix}${crypto.randomBytes(bytes).toString('hex')}`;
}

function safeParseJsonArray(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let aiAgentColumnsEnsured = false;
async function ensureAiAgentColumns(db) {
  if (aiAgentColumnsEnsured) return;
  try {
    await db.get(
      'SELECT reply_in_collabs, reply_in_quotes, allow_web_search, only_verified_users, allow_user_location, allow_post_media, allow_account_profiles, allow_bio_websites, allow_account_mentions FROM ai_agents LIMIT 1'
    );
    aiAgentColumnsEnsured = true;
    return;
  } catch {
    // Attempt idempotent column additions on SQLite & Postgres
  }
  const alters = [
    'ALTER TABLE ai_agents ADD COLUMN reply_in_collabs INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE ai_agents ADD COLUMN reply_in_quotes INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE ai_agents ADD COLUMN allow_web_search INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE ai_agents ADD COLUMN only_verified_users INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE ai_agents ADD COLUMN allow_user_location INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE ai_agents ADD COLUMN allow_post_media INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE ai_agents ADD COLUMN allow_account_profiles INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE ai_agents ADD COLUMN allow_bio_websites INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE ai_agents ADD COLUMN allow_account_mentions INTEGER NOT NULL DEFAULT 0',
  ];
  for (const sql of alters) {
    try {
      await db.run(sql);
    } catch {
      // ignore if column already exists
    }
  }
  aiAgentColumnsEnsured = true;
}

export function registerDeveloperRoutes(app, db, options = {}) {
  const passthrough = (_req, _res, next) => next();
  const requireAuth = options.requireAuth;
  const sensitiveLimiter = options.sensitiveLimiter || passthrough;
  const authLimiter = options.authLimiter || passthrough;
  const isProd =
    options.isProd ??
    (process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL && process.env.VERCEL_ENV !== 'development'));

  // ── Developer Portal: Overview ──────────────────────────────────────────────
  app.get('/api/developer/overview', requireAuth, async (req, res) => {
    await ensureAiAgentColumns(db);
    const apps = await db.all(
      `SELECT id, name, description, website_url, client_id, redirect_uris, scopes, webhook_url, webhook_secret, is_active, created_at
       FROM developer_apps
       WHERE owner_id = ?
       ORDER BY created_at DESC`,
      req.user.id
    );

    const agents = await db.all(
      `SELECT a.id, a.app_id, a.bot_user_id, a.mode, a.provider, a.model, a.api_base_url,
              a.api_key_encrypted, a.system_prompt, a.webhook_url, a.is_active,
              a.reply_in_posts, a.reply_in_comments, a.reply_in_collabs, a.reply_in_quotes,
              a.allow_boo_context, a.allow_web_search, a.only_verified_users, a.allow_user_location, a.allow_post_media, a.allow_account_profiles, a.allow_bio_websites, a.allow_account_mentions, a.created_at,
              u.username as bot_username, u.display_alias as bot_alias, u.avatar_url as bot_avatar
       FROM ai_agents a
       JOIN users u ON u.id = a.bot_user_id
       WHERE a.owner_id = ?
       ORDER BY a.created_at DESC`,
      req.user.id
    );

    const agentIds = agents.map((a) => a.id);
    let logs = [];
    if (agentIds.length > 0) {
      const ph = agentIds.map(() => '?').join(', ');
      logs = await db.all(
        `SELECT l.id, l.agent_id, l.trigger_post_id, l.trigger_comment_id, l.reply_comment_id,
                l.status, l.error_message, l.latency_ms, l.created_at,
                u.username as requester_username
         FROM ai_invocation_logs l
         LEFT JOIN users u ON u.id = l.requester_id
         WHERE l.agent_id IN (${ph})
         ORDER BY l.created_at DESC
         LIMIT 40`,
        ...agentIds
      );
    }

    res.json({
      apps: apps.map((a) => ({
        ...a,
        redirect_uris: safeParseJsonArray(a.redirect_uris),
        is_active: Boolean(a.is_active),
      })),
      agents: agents.map((a) => ({
        id: a.id,
        app_id: a.app_id,
        bot_user_id: a.bot_user_id,
        bot_username: a.bot_username,
        bot_alias: a.bot_alias,
        bot_avatar: a.bot_avatar,
        mode: a.mode,
        provider: a.provider,
        model: a.model,
        api_base_url: a.api_base_url,
        has_api_key: Boolean(a.api_key_encrypted),
        system_prompt: a.system_prompt,
        webhook_url: a.webhook_url,
        is_active: Boolean(a.is_active),
        reply_in_posts: Boolean(a.reply_in_posts),
        reply_in_comments: Boolean(a.reply_in_comments),
        reply_in_collabs: a.reply_in_collabs === undefined ? true : Boolean(a.reply_in_collabs),
        reply_in_quotes: a.reply_in_quotes === undefined ? true : Boolean(a.reply_in_quotes),
        allow_boo_context: Boolean(a.allow_boo_context),
        allow_web_search: a.allow_web_search === undefined ? true : Boolean(a.allow_web_search),
        only_verified_users: Boolean(a.only_verified_users),
        allow_user_location: Boolean(a.allow_user_location),
        allow_post_media: Boolean(a.allow_post_media),
        allow_account_profiles: Boolean(a.allow_account_profiles),
        allow_bio_websites: Boolean(a.allow_bio_websites),
        allow_account_mentions: Boolean(a.allow_account_mentions),
        created_at: a.created_at,
      })),
      logs,
    });
  });

  // ── Developer Portal: Create App ────────────────────────────────────────────
  app.post('/api/developer/apps', requireAuth, sensitiveLimiter, async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(60),
      description: z.string().trim().max(240).optional().default(''),
      websiteUrl: z.string().trim().max(200).optional().default(''),
      redirectUris: z.array(z.string().trim().url()).min(1).max(10),
      scopes: z.string().trim().max(200).optional().default('profile:read posts:write'),
      webhookUrl: z.string().trim().max(300).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid app details' });
    }
    const { name, description, websiteUrl, redirectUris, scopes, webhookUrl } = parsed.data;

    const cleanRedirects = [];
    for (const uri of redirectUris) {
      const check = validateSafeBrowserUrl(uri);
      if (!check.ok) {
        return res.status(400).json({ error: `Invalid redirect URI: ${check.error}` });
      }
      if (isProd && check.url.protocol === 'http:') {
        const h = check.url.hostname.toLowerCase();
        if (h !== 'localhost' && h !== '127.0.0.1') {
          return res.status(400).json({ error: 'Production OAuth redirect URIs must use https:// (except localhost).' });
        }
      }
      cleanRedirects.push(check.normalized);
    }

    let cleanWebsiteUrl = '';
    if (websiteUrl) {
      const webCheck = await validateOutboundUrl(websiteUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: false });
      if (!webCheck.ok) {
        return res.status(400).json({ error: `Invalid website URL: ${webCheck.error}` });
      }
      cleanWebsiteUrl = webCheck.normalized;
    }

    const parsedScopes = parseValidatedScopes(scopes);
    if (!parsedScopes.ok) {
      return res.status(400).json({ error: `Unsupported OAuth scope: ${parsedScopes.invalid.join(', ')}` });
    }

    let cleanWebhookUrl = '';
    if (webhookUrl) {
      const whCheck = await validateOutboundUrl(webhookUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: true });
      if (!whCheck.ok) {
        return res.status(400).json({ error: `Invalid webhook URL: ${whCheck.error}` });
      }
      cleanWebhookUrl = whCheck.normalized;
    }

    const id = generateId();
    const clientId = randomToken('boo_app_', 12);
    const clientSecret = randomToken('boo_sec_', 24);
    const webhookSecret = randomToken('boo_whsec_', 20);
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO developer_apps
       (id, owner_id, name, description, website_url, client_id, client_secret_hash, redirect_uris, scopes, webhook_url, webhook_secret, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      id,
      req.user.id,
      name,
      description,
      cleanWebsiteUrl,
      clientId,
      sha256(clientSecret),
      JSON.stringify(cleanRedirects),
      parsedScopes.normalized,
      cleanWebhookUrl,
      webhookSecret,
      now
    );

    res.status(201).json({
      app: {
        id,
        name,
        description,
        website_url: cleanWebsiteUrl,
        client_id: clientId,
        redirect_uris: cleanRedirects,
        scopes: parsedScopes.normalized,
        webhook_url: cleanWebhookUrl,
        webhook_secret: webhookSecret,
        is_active: true,
        created_at: now,
      },
      client_secret: clientSecret,
    });
  });

  app.patch('/api/developer/apps/:id', requireAuth, sensitiveLimiter, async (req, res) => {
    const existing = await db.get('SELECT id, owner_id FROM developer_apps WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: 'App not found' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

    const schema = z.object({
      name: z.string().trim().min(2).max(60).optional(),
      description: z.string().trim().max(240).optional(),
      websiteUrl: z.string().trim().max(200).optional(),
      redirectUris: z.array(z.string().trim().url()).min(1).max(10).optional(),
      scopes: z.string().trim().max(200).optional(),
      webhookUrl: z.string().trim().max(300).optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid update payload' });

    const d = parsed.data;
    let cleanRedirects;
    if (d.redirectUris !== undefined) {
      cleanRedirects = [];
      for (const uri of d.redirectUris) {
        const check = validateSafeBrowserUrl(uri);
        if (!check.ok) {
          return res.status(400).json({ error: `Invalid redirect URI: ${check.error}` });
        }
        if (isProd && check.url.protocol === 'http:') {
          const h = check.url.hostname.toLowerCase();
          if (h !== 'localhost' && h !== '127.0.0.1') {
            return res.status(400).json({ error: 'Production OAuth redirect URIs must use https:// (except localhost).' });
          }
        }
        cleanRedirects.push(check.normalized);
      }
    }

    let cleanWebsiteUrl;
    if (d.websiteUrl !== undefined) {
      if (d.websiteUrl === '') {
        cleanWebsiteUrl = '';
      } else {
        const webCheck = await validateOutboundUrl(d.websiteUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: false });
        if (!webCheck.ok) {
          return res.status(400).json({ error: `Invalid website URL: ${webCheck.error}` });
        }
        cleanWebsiteUrl = webCheck.normalized;
      }
    }

    let cleanScopes;
    if (d.scopes !== undefined) {
      const parsedScopes = parseValidatedScopes(d.scopes);
      if (!parsedScopes.ok) {
        return res.status(400).json({ error: `Unsupported OAuth scope: ${parsedScopes.invalid.join(', ')}` });
      }
      cleanScopes = parsedScopes.normalized;
    }

    let cleanWebhookUrl;
    if (d.webhookUrl !== undefined) {
      if (d.webhookUrl === '') {
        cleanWebhookUrl = '';
      } else {
        const whCheck = await validateOutboundUrl(d.webhookUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: true });
        if (!whCheck.ok) {
          return res.status(400).json({ error: `Invalid webhook URL: ${whCheck.error}` });
        }
        cleanWebhookUrl = whCheck.normalized;
      }
    }

    if (d.name !== undefined) await db.run('UPDATE developer_apps SET name = ? WHERE id = ?', d.name, existing.id);
    if (d.description !== undefined) await db.run('UPDATE developer_apps SET description = ? WHERE id = ?', d.description, existing.id);
    if (cleanWebsiteUrl !== undefined) await db.run('UPDATE developer_apps SET website_url = ? WHERE id = ?', cleanWebsiteUrl, existing.id);
    if (cleanRedirects !== undefined) await db.run('UPDATE developer_apps SET redirect_uris = ? WHERE id = ?', JSON.stringify(cleanRedirects), existing.id);
    if (cleanScopes !== undefined) await db.run('UPDATE developer_apps SET scopes = ? WHERE id = ?', cleanScopes, existing.id);
    if (cleanWebhookUrl !== undefined) await db.run('UPDATE developer_apps SET webhook_url = ? WHERE id = ?', cleanWebhookUrl, existing.id);
    if (d.isActive !== undefined) await db.run('UPDATE developer_apps SET is_active = ? WHERE id = ?', d.isActive ? 1 : 0, existing.id);

    res.json({ ok: true });
  });

  app.post('/api/developer/apps/:id/rotate-secret', requireAuth, sensitiveLimiter, async (req, res) => {
    const existing = await db.get('SELECT id, owner_id FROM developer_apps WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: 'App not found' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    const nextSecret = randomToken('boo_sec_', 24);
    await db.run('UPDATE developer_apps SET client_secret_hash = ? WHERE id = ?', sha256(nextSecret), existing.id);
    res.json({ client_secret: nextSecret });
  });

  app.post('/api/developer/apps/:id/personal-token', requireAuth, sensitiveLimiter, async (req, res) => {
    const existing = await db.get('SELECT id, owner_id, client_id, scopes FROM developer_apps WHERE id = ? AND is_active = 1', req.params.id);
    if (!existing) return res.status(404).json({ error: 'App not found or inactive' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

    const accessToken = randomToken('boo_at_', 24);
    const refreshToken = randomToken('boo_rt_', 24);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600_000).toISOString();
    const scope = existing.scopes || 'profile:read posts:read posts:write';

    await db.run(
      `INSERT INTO oauth_tokens (id, client_id, user_id, access_token_hash, refresh_token_hash, scope, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      generateId(),
      existing.client_id,
      req.user.id,
      sha256(accessToken),
      sha256(refreshToken),
      scope,
      expiresAt,
      now
    );

    res.status(201).json({
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: 30 * 24 * 3600,
      scope,
    });
  });

  app.delete('/api/developer/apps/:id', requireAuth, async (req, res) => {
    const existing = await db.get('SELECT id, owner_id FROM developer_apps WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: 'App not found' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    await db.run('DELETE FROM developer_apps WHERE id = ?', existing.id);
    res.json({ ok: true });
  });

  // ── Developer Portal: Connect Boo Account to AI Agent ───────────────────────
  app.post('/api/developer/ai-agents', requireAuth, authLimiter, async (req, res) => {
    await ensureAiAgentColumns(db);
    const schema = z.object({
      appId: z.string().trim().optional().nullable(),
      targetUsername: z.string().trim().optional().default(''),
      targetPassword: z.string().optional().default(''),
      mode: z.enum(['llm', 'webhook']).default('llm'),
      provider: z.enum(['openai', 'gemini', 'anthropic', 'deepseek', 'xai', 'groq', 'custom']).default('openai'),
      model: z.string().trim().max(80).optional().default('gpt-4o-mini'),
      apiBaseUrl: z.string().trim().max(300).optional().default(''),
      apiKey: z.string().trim().max(400).optional().default(''),
      systemPrompt: z.string().trim().max(2000).optional().default('You are a helpful AI assistant on Boo. Answer clearly and concisely based on the post or thread context.'),
      webhookUrl: z.string().trim().max(300).optional().default(''),
      replyInPosts: z.boolean().optional().default(true),
      replyInComments: z.boolean().optional().default(true),
      replyInCollabs: z.boolean().optional().default(true),
      replyInQuotes: z.boolean().optional().default(true),
      allowBooContext: z.boolean().optional().default(false),
      allowWebSearch: z.boolean().optional().default(true),
      onlyVerifiedUsers: z.boolean().optional().default(false),
      allowUserLocation: z.boolean().optional().default(false),
      allowPostMedia: z.boolean().optional().default(false),
      allowAccountProfiles: z.boolean().optional().default(false),
      allowBioWebsites: z.boolean().optional().default(false),
      allowAccountMentions: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid AI agent configuration' });
    }
    const d = parsed.data;

    let botUserId = req.user.id;
    const targetUname = d.targetUsername.replace(/^@/, '').toLowerCase();
    if (targetUname && targetUname !== req.user.username.toLowerCase()) {
      const targetUser = await db.get(
        'SELECT id, password_hash FROM users WHERE LOWER(username) = ?',
        targetUname
      );
      if (!targetUser) {
        return res.status(404).json({ error: `Account @${targetUname} was not found on Boo.` });
      }
      if (!d.targetPassword || !verifySecret(d.targetPassword, targetUser.password_hash)) {
        await logSecurityEvent(db, {
          eventType: 'AI_AGENT_TARGET_AUTH_FAILED',
          severity: 'warn',
          userId: req.user.id,
          req,
          detail: { targetUsername: targetUname },
        });
        return res.status(403).json({ error: 'Password verification failed for the target Boo account.' });
      }
      botUserId = targetUser.id;
    }

    if (d.mode === 'llm') {
      if (d.provider === 'custom' && !/^https?:\/\/.+/i.test(d.apiBaseUrl)) {
        return res.status(400).json({ error: 'A valid https:// or http:// endpoint URL is required for Custom AI.' });
      }
      if (d.provider !== 'custom' && !d.apiKey) {
        return res.status(400).json({ error: 'An LLM API key is required for this provider.' });
      }
    }
    let cleanApiBaseUrl = '';
    if (d.apiBaseUrl) {
      const baseCheck = await validateOutboundUrl(d.apiBaseUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: true });
      if (!baseCheck.ok) {
        return res.status(400).json({ error: `Blocked unsafe API base URL: ${baseCheck.error}` });
      }
      cleanApiBaseUrl = baseCheck.normalized;
    }
    let cleanWebhookUrl = '';
    if (d.mode === 'webhook') {
      if (!/^https?:\/\/.+/i.test(d.webhookUrl)) {
        return res.status(400).json({ error: 'A valid https:// webhook URL is required for Webhook mode.' });
      }
      const whCheck = await validateOutboundUrl(d.webhookUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: true });
      if (!whCheck.ok) {
        return res.status(400).json({ error: `Blocked unsafe webhook URL: ${whCheck.error}` });
      }
      cleanWebhookUrl = whCheck.normalized;
    } else if (d.webhookUrl) {
      const whCheck = await validateOutboundUrl(d.webhookUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: true });
      if (!whCheck.ok) {
        return res.status(400).json({ error: `Blocked unsafe webhook URL: ${whCheck.error}` });
      }
      cleanWebhookUrl = whCheck.normalized;
    }
    if (d.appId) {
      const appRow = await db.get('SELECT id, owner_id FROM developer_apps WHERE id = ?', d.appId);
      if (!appRow || appRow.owner_id !== req.user.id) {
        return res.status(400).json({ error: 'Invalid developer app selected.' });
      }
    }

    const existing = await db.get('SELECT id FROM ai_agents WHERE bot_user_id = ?', botUserId);
    if (existing) {
      return res.status(409).json({ error: 'This Boo account is already connected to an AI agent.' });
    }

    const id = generateId();
    const now = new Date().toISOString();
    const encryptedKey = d.apiKey ? encryptApiKey(d.apiKey) : '';

    await db.run(
      `INSERT INTO ai_agents
       (id, app_id, bot_user_id, owner_id, mode, provider, model, api_base_url, api_key_encrypted, system_prompt, webhook_url, is_active, reply_in_posts, reply_in_comments, reply_in_collabs, reply_in_quotes, allow_boo_context, allow_web_search, only_verified_users, allow_user_location, allow_post_media, allow_account_profiles, allow_bio_websites, allow_account_mentions, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      d.appId || null,
      botUserId,
      req.user.id,
      d.mode,
      d.provider,
      d.model,
      cleanApiBaseUrl,
      encryptedKey,
      d.systemPrompt,
      cleanWebhookUrl,
      d.replyInPosts ? 1 : 0,
      d.replyInComments ? 1 : 0,
      d.replyInCollabs ? 1 : 0,
      d.replyInQuotes ? 1 : 0,
      d.allowBooContext ? 1 : 0,
      d.allowWebSearch ? 1 : 0,
      d.onlyVerifiedUsers ? 1 : 0,
      d.allowUserLocation ? 1 : 0,
      d.allowPostMedia ? 1 : 0,
      d.allowAccountProfiles ? 1 : 0,
      d.allowBioWebsites ? 1 : 0,
      d.allowAccountMentions ? 1 : 0,
      now
    );

    await db.run('UPDATE users SET is_ai_agent = 1 WHERE id = ?', botUserId);

    res.status(201).json({ id, bot_user_id: botUserId, created_at: now });
  });

  app.patch('/api/developer/ai-agents/:id', requireAuth, sensitiveLimiter, async (req, res) => {
    await ensureAiAgentColumns(db);
    const existing = await db.get('SELECT * FROM ai_agents WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: 'AI agent not found' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

    const schema = z.object({
      mode: z.enum(['llm', 'webhook']).optional(),
      provider: z.enum(['openai', 'gemini', 'anthropic', 'deepseek', 'xai', 'groq', 'custom']).optional(),
      model: z.string().trim().max(80).optional(),
      apiBaseUrl: z.string().trim().max(300).optional(),
      apiKey: z.string().trim().max(400).optional(),
      systemPrompt: z.string().trim().max(2000).optional(),
      webhookUrl: z.string().trim().max(300).optional(),
      isActive: z.boolean().optional(),
      replyInPosts: z.boolean().optional(),
      replyInComments: z.boolean().optional(),
      replyInCollabs: z.boolean().optional(),
      replyInQuotes: z.boolean().optional(),
      allowBooContext: z.boolean().optional(),
      allowWebSearch: z.boolean().optional(),
      onlyVerifiedUsers: z.boolean().optional(),
      allowUserLocation: z.boolean().optional(),
      allowPostMedia: z.boolean().optional(),
      allowAccountProfiles: z.boolean().optional(),
      allowBioWebsites: z.boolean().optional(),
      allowAccountMentions: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid AI agent update' });

    const d = parsed.data;
    let cleanApiBaseUrl;
    if (d.apiBaseUrl !== undefined) {
      if (d.apiBaseUrl === '') {
        cleanApiBaseUrl = '';
      } else {
        const baseCheck = await validateOutboundUrl(d.apiBaseUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: true });
        if (!baseCheck.ok) {
          return res.status(400).json({ error: `Blocked unsafe API base URL: ${baseCheck.error}` });
        }
        cleanApiBaseUrl = baseCheck.normalized;
      }
    }
    let cleanWebhookUrl;
    if (d.webhookUrl !== undefined) {
      if (d.webhookUrl === '') {
        cleanWebhookUrl = '';
      } else {
        const whCheck = await validateOutboundUrl(d.webhookUrl, { isProd, allowLocalhostInTest: !isProd, resolveDns: true });
        if (!whCheck.ok) {
          return res.status(400).json({ error: `Blocked unsafe webhook URL: ${whCheck.error}` });
        }
        cleanWebhookUrl = whCheck.normalized;
      }
    }
    if (d.mode !== undefined) await db.run('UPDATE ai_agents SET mode = ? WHERE id = ?', d.mode, existing.id);
    if (d.provider !== undefined) await db.run('UPDATE ai_agents SET provider = ? WHERE id = ?', d.provider, existing.id);
    if (d.model !== undefined) await db.run('UPDATE ai_agents SET model = ? WHERE id = ?', d.model, existing.id);
    if (cleanApiBaseUrl !== undefined) await db.run('UPDATE ai_agents SET api_base_url = ? WHERE id = ?', cleanApiBaseUrl, existing.id);
    if (d.apiKey) await db.run('UPDATE ai_agents SET api_key_encrypted = ? WHERE id = ?', encryptApiKey(d.apiKey), existing.id);
    if (d.systemPrompt !== undefined) await db.run('UPDATE ai_agents SET system_prompt = ? WHERE id = ?', d.systemPrompt, existing.id);
    if (cleanWebhookUrl !== undefined) await db.run('UPDATE ai_agents SET webhook_url = ? WHERE id = ?', cleanWebhookUrl, existing.id);
    if (d.isActive !== undefined) await db.run('UPDATE ai_agents SET is_active = ? WHERE id = ?', d.isActive ? 1 : 0, existing.id);
    if (d.replyInPosts !== undefined) await db.run('UPDATE ai_agents SET reply_in_posts = ? WHERE id = ?', d.replyInPosts ? 1 : 0, existing.id);
    if (d.replyInComments !== undefined) await db.run('UPDATE ai_agents SET reply_in_comments = ? WHERE id = ?', d.replyInComments ? 1 : 0, existing.id);
    if (d.replyInCollabs !== undefined) await db.run('UPDATE ai_agents SET reply_in_collabs = ? WHERE id = ?', d.replyInCollabs ? 1 : 0, existing.id);
    if (d.replyInQuotes !== undefined) await db.run('UPDATE ai_agents SET reply_in_quotes = ? WHERE id = ?', d.replyInQuotes ? 1 : 0, existing.id);
    if (d.allowBooContext !== undefined) await db.run('UPDATE ai_agents SET allow_boo_context = ? WHERE id = ?', d.allowBooContext ? 1 : 0, existing.id);
    if (d.allowWebSearch !== undefined) await db.run('UPDATE ai_agents SET allow_web_search = ? WHERE id = ?', d.allowWebSearch ? 1 : 0, existing.id);
    if (d.onlyVerifiedUsers !== undefined) await db.run('UPDATE ai_agents SET only_verified_users = ? WHERE id = ?', d.onlyVerifiedUsers ? 1 : 0, existing.id);
    if (d.allowUserLocation !== undefined) await db.run('UPDATE ai_agents SET allow_user_location = ? WHERE id = ?', d.allowUserLocation ? 1 : 0, existing.id);
    if (d.allowPostMedia !== undefined) await db.run('UPDATE ai_agents SET allow_post_media = ? WHERE id = ?', d.allowPostMedia ? 1 : 0, existing.id);
    if (d.allowAccountProfiles !== undefined) await db.run('UPDATE ai_agents SET allow_account_profiles = ? WHERE id = ?', d.allowAccountProfiles ? 1 : 0, existing.id);
    if (d.allowBioWebsites !== undefined) await db.run('UPDATE ai_agents SET allow_bio_websites = ? WHERE id = ?', d.allowBioWebsites ? 1 : 0, existing.id);
    if (d.allowAccountMentions !== undefined) await db.run('UPDATE ai_agents SET allow_account_mentions = ? WHERE id = ?', d.allowAccountMentions ? 1 : 0, existing.id);

    res.json({ ok: true });
  });

  app.delete('/api/developer/ai-agents/:id', requireAuth, async (req, res) => {
    const existing = await db.get('SELECT id, owner_id, bot_user_id FROM ai_agents WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: 'AI agent not found' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    await db.run('DELETE FROM ai_agents WHERE id = ?', existing.id);
    await db.run('UPDATE users SET is_ai_agent = 0 WHERE id = ?', existing.bot_user_id);
    res.json({ ok: true });
  });

  app.post('/api/developer/ai-agents/:id/test', requireAuth, sensitiveLimiter, async (req, res) => {
    const agent = await db.get(
      `SELECT a.*, u.username as bot_username, app.webhook_secret as app_webhook_secret
       FROM ai_agents a
       JOIN users u ON u.id = a.bot_user_id
       LEFT JOIN developer_apps app ON app.id = a.app_id
       WHERE a.id = ?`,
      req.params.id
    );
    if (!agent) return res.status(404).json({ error: 'AI agent not found' });
    if (agent.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

    const prompt = String(req.body?.prompt || `Hello @${agent.bot_username}, summarize what is happening on Boo today.`).trim();
    try {
      const mentioned = Array.from(
        new Set(
          Array.from(prompt.matchAll(/(?:^|[\s(])@([a-z0-9_]{3,24})/gi), (m) => m[1].toLowerCase())
        )
      );
      const allowAllPosts = Number(agent.allow_boo_context) === 1;
      const allowAccountProfiles = Number(agent.allow_account_profiles) === 1;
      const allowBioWebsites = Number(agent.allow_bio_websites) === 1;
      const allowAccountMentions = Number(agent.allow_account_mentions) === 1;
      const allowPostMedia = Number(agent.allow_post_media) === 1;
      const booContext =
        allowAllPosts || allowAccountProfiles || allowBioWebsites || allowAccountMentions
          ? await buildBooPlatformContext(db, {
              queryText: prompt,
              postAuthorId: agent.bot_user_id,
              mentionedUsernames: mentioned,
              botUsername: agent.bot_username,
              extraUserIds: [req.user.id],
              allowAllPosts,
              allowAccountProfiles,
              allowBioWebsites,
              allowAccountMentions,
              allowPostMedia,
              isProd,
            })
          : null;
      const result = await invokeAiAgent(agent, {
        threadContext: {
          post: {
            id: 'test-post',
            author_username: req.user.username,
            author_alias: req.user.display_alias,
            content: prompt,
            subscribers_only: 0,
          },
          quotedPost: null,
          commentChain: [],
        },
        booContext,
        triggerText: prompt,
        eventPayload: {
          event: 'test',
          agent: { id: agent.id, username: agent.bot_username },
          trigger: { content: prompt },
          ...(booContext ? { boo_context: booContext } : {}),
        },
        webhookSecret: agent.app_webhook_secret || '',
      });
      res.json({ ok: true, reply: result.replyText, latencyMs: result.latencyMs });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Test invocation failed' });
    }
  });

  // ── OAuth 2.0 ("Sign in with Boo") ──────────────────────────────────────────
  app.get('/api/oauth/client/:clientId', async (req, res) => {
    const appRow = await db.get(
      `SELECT a.name, a.description, a.website_url, a.client_id, a.redirect_uris, a.scopes, a.is_active,
              u.display_alias as owner_alias, u.username as owner_username
       FROM developer_apps a
       JOIN users u ON u.id = a.owner_id
       WHERE a.client_id = ?`,
      req.params.clientId
    );
    if (!appRow || !appRow.is_active) {
      return res.status(404).json({ error: 'OAuth application not found or inactive.' });
    }
    const redirectUri = typeof req.query.redirect_uri === 'string' ? req.query.redirect_uri : '';
    const allowedUris = safeParseJsonArray(appRow.redirect_uris);
    if (redirectUri && !allowedUris.includes(redirectUri)) {
      return res.status(400).json({ error: 'Invalid redirect_uri for this application.' });
    }
    res.json({
      client_id: appRow.client_id,
      name: appRow.name,
      description: appRow.description,
      website_url: appRow.website_url,
      scopes: appRow.scopes,
      owner_alias: appRow.owner_alias,
      owner_username: appRow.owner_username,
    });
  });

  app.post('/api/oauth/approve', requireAuth, sensitiveLimiter, async (req, res) => {
    const schema = z.object({
      client_id: z.string().min(4),
      redirect_uri: z.string().url(),
      scope: z.string().optional().default('profile:read'),
      state: z.string().optional().default(''),
      code_challenge: z.string().optional().default(''),
      code_challenge_method: z.enum(['', 'S256', 'plain']).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid OAuth authorization request.' });
    }
    const d = parsed.data;
    const redirCheck = validateSafeBrowserUrl(d.redirect_uri);
    if (!redirCheck.ok) {
      return res.status(400).json({ error: 'Invalid or unsafe redirect_uri.' });
    }
    const appRow = await db.get('SELECT * FROM developer_apps WHERE client_id = ? AND is_active = 1', d.client_id);
    if (!appRow) return res.status(404).json({ error: 'Application not found.' });

    const allowedUris = safeParseJsonArray(appRow.redirect_uris);
    if (!allowedUris.includes(d.redirect_uri)) {
      return res.status(400).json({ error: 'redirect_uri is not registered for this application.' });
    }

    const reqScopes = parseValidatedScopes(d.scope);
    if (!reqScopes.ok) {
      return res.status(400).json({ error: `Unsupported OAuth scope requested: ${reqScopes.invalid.join(', ')}` });
    }
    const appScopes = parseValidatedScopes(appRow.scopes || 'profile:read');
    const appAllowedSet = new Set(appScopes.ok ? appScopes.list : ['profile:read']);
    const unauthorizedScopes = reqScopes.list.filter((s) => !appAllowedSet.has(s));
    if (unauthorizedScopes.length > 0) {
      return res.status(400).json({
        error: `Requested scope exceeds application registration: ${unauthorizedScopes.join(', ')}`,
      });
    }

    const code = randomToken('boo_code_', 24);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

    await db.run(
      `INSERT INTO oauth_authorization_codes
       (code, client_id, user_id, redirect_uri, scope, code_challenge, code_challenge_method, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      code,
      d.client_id,
      req.user.id,
      d.redirect_uri,
      reqScopes.normalized,
      d.code_challenge || '',
      d.code_challenge_method || '',
      expiresAt,
      now
    );

    const url = new URL(d.redirect_uri);
    url.searchParams.set('code', code);
    if (d.state) url.searchParams.set('state', d.state);
    res.json({ code, redirectUrl: url.toString() });
  });

  app.post('/api/oauth/token', sensitiveLimiter, async (req, res) => {
    const grantType = String(req.body?.grant_type || 'authorization_code');
    const clientId = String(req.body?.client_id || '');
    const clientSecret = String(req.body?.client_secret || '');

    const appRow = await db.get('SELECT * FROM developer_apps WHERE client_id = ? AND is_active = 1', clientId);
    if (!appRow) return res.status(401).json({ error: 'invalid_client' });

    if (grantType === 'authorization_code') {
      const code = String(req.body?.code || '');
      const redirectUri = String(req.body?.redirect_uri || '');
      const codeVerifier = String(req.body?.code_verifier || '');

      const authCode = await db.get('SELECT * FROM oauth_authorization_codes WHERE code = ? AND client_id = ?', code, clientId);
      if (!authCode || authCode.used_at || authCode.expires_at < new Date().toISOString()) {
        return res.status(400).json({ error: 'invalid_grant' });
      }
      if (authCode.redirect_uri !== redirectUri) {
        return res.status(400).json({ error: 'redirect_uri_mismatch' });
      }

      if (authCode.code_challenge) {
        if (!codeVerifier) return res.status(400).json({ error: 'code_verifier_required' });
        const computed =
          authCode.code_challenge_method === 'S256'
            ? crypto.createHash('sha256').update(codeVerifier).digest('base64url')
            : codeVerifier;
        if (!timingSafeStringEqual(computed, authCode.code_challenge)) {
          return res.status(400).json({ error: 'invalid_code_verifier' });
        }
        if (clientSecret && !timingSafeStringEqual(sha256(clientSecret), appRow.client_secret_hash)) {
          return res.status(401).json({ error: 'invalid_client_secret' });
        }
      } else {
        if (!clientSecret || !timingSafeStringEqual(sha256(clientSecret), appRow.client_secret_hash)) {
          return res.status(401).json({ error: 'invalid_client_secret' });
        }
      }

      const now = new Date().toISOString();
      const claimed = await db.run(
        'UPDATE oauth_authorization_codes SET used_at = ? WHERE code = ? AND client_id = ? AND used_at IS NULL',
        now,
        code,
        clientId
      );
      if (!claimed?.changes) {
        return res.status(400).json({ error: 'invalid_grant' });
      }

      const accessToken = randomToken('boo_at_', 24);
      const refreshToken = randomToken('boo_rt_', 24);
      const expiresAt = new Date(Date.now() + 3600_000).toISOString();

      await db.run(
        `INSERT INTO oauth_tokens (id, client_id, user_id, access_token_hash, refresh_token_hash, scope, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        generateId(),
        clientId,
        authCode.user_id,
        sha256(accessToken),
        sha256(refreshToken),
        authCode.scope,
        expiresAt,
        now
      );

      return res.json({
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: 'Bearer',
        expires_in: 3600,
        scope: authCode.scope,
      });
    }

    if (grantType === 'refresh_token') {
      if (!clientSecret || !timingSafeStringEqual(sha256(clientSecret), appRow.client_secret_hash)) {
        return res.status(401).json({ error: 'invalid_client_secret' });
      }
      const rt = String(req.body?.refresh_token || '');
      const existing = await db.get(
        'SELECT * FROM oauth_tokens WHERE refresh_token_hash = ? AND client_id = ? AND revoked_at IS NULL',
        sha256(rt),
        clientId
      );
      if (!existing) return res.status(400).json({ error: 'invalid_grant' });

      const now = new Date().toISOString();
      const revoked = await db.run(
        'UPDATE oauth_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
        now,
        existing.id
      );
      if (!revoked?.changes) {
        return res.status(400).json({ error: 'invalid_grant' });
      }

      const accessToken = randomToken('boo_at_', 24);
      const refreshToken = randomToken('boo_rt_', 24);
      const expiresAt = new Date(Date.now() + 3600_000).toISOString();
      await db.run(
        `INSERT INTO oauth_tokens (id, client_id, user_id, access_token_hash, refresh_token_hash, scope, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        generateId(),
        clientId,
        existing.user_id,
        sha256(accessToken),
        sha256(refreshToken),
        existing.scope,
        expiresAt,
        now
      );
      return res.json({
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: 'Bearer',
        expires_in: 3600,
        scope: existing.scope,
      });
    }

    return res.status(400).json({ error: 'unsupported_grant_type' });
  });

  app.post('/api/oauth/revoke', sensitiveLimiter, async (req, res) => {
    const token = String(req.body?.token || '');
    if (!token) return res.status(400).json({ error: 'token required' });
    const hash = sha256(token);
    await db.run(
      'UPDATE oauth_tokens SET revoked_at = ? WHERE (access_token_hash = ? OR refresh_token_hash = ?) AND revoked_at IS NULL',
      new Date().toISOString(),
      hash,
      hash
    );
    res.json({ ok: true });
  });

  // ── Public Scoped Boo API (/api/v1/*) ───────────────────────────────────────
  function requireOAuthScope(scopeNeeded) {
    return async (req, res, next) => {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (!token) return res.status(401).json({ error: 'Bearer access token required' });
      if (token.startsWith('boo_sec_')) {
        return res.status(401).json({
          error: 'You passed a Client Secret (boo_sec_...). Use an Access Token (boo_at_...) from /api/oauth/token or click Generate Access Token in the Developer Portal.',
        });
      }

      const tok = await db.get(
        'SELECT * FROM oauth_tokens WHERE access_token_hash = ? AND revoked_at IS NULL',
        sha256(token)
      );
      if (!tok || tok.expires_at < new Date().toISOString()) {
        return res.status(401).json({ error: 'Invalid or expired access token' });
      }
      const scopes = String(tok.scope || '').split(/[\s,]+/).filter(Boolean);
      if (scopeNeeded && !scopes.includes(scopeNeeded)) {
        return res.status(403).json({ error: `Missing required scope: ${scopeNeeded}` });
      }
      const user = await db.get(
        `SELECT id, username, display_alias, bio, city, avatar_url, kyc_status, is_organization, org_verified, is_ai_agent, created_at
         FROM users WHERE id = ?`,
        tok.user_id
      );
      if (!user) return res.status(401).json({ error: 'User not found' });
      req.oauthUser = user;
      req.oauthScopes = scopes;
      next();
    };
  }

  app.get('/api/v1/me', requireOAuthScope('profile:read'), (req, res) => {
    res.json({ user: req.oauthUser, scopes: req.oauthScopes });
  });

  app.get('/api/v1/users/by/username/:username', requireOAuthScope('profile:read'), async (req, res) => {
    const uname = String(req.params.username || '').replace(/^@/, '').toLowerCase();
    const row = await db.get(
      `SELECT id, username, display_alias, bio, city, website_url, profile_links, org_name, avatar_url,
              kyc_status, is_organization, org_verified, is_ai_agent, created_at,
              (SELECT COUNT(*) FROM follows f WHERE f.target_user_id = users.id) as followers_count,
              (SELECT COUNT(*) FROM follows f WHERE f.follower_id = users.id) as following_count,
              (SELECT COUNT(*) FROM posts p WHERE p.author_id = users.id AND COALESCE(p.is_deleted, 0) = 0) as posts_count
       FROM users WHERE LOWER(username) = ?`,
      uname
    );
    if (!row) return res.status(404).json({ error: 'User not found' });
    res.json({
      user: {
        ...row,
        profile_links: safeParseJsonArray(row.profile_links),
        followers_count: Number(row.followers_count || 0),
        following_count: Number(row.following_count || 0),
        posts_count: Number(row.posts_count || 0),
      },
    });
  });

  app.get('/api/v1/posts', requireOAuthScope('posts:read'), async (req, res) => {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const offset = Math.max(0, Number(req.query.offset || 0));
    const username = String(req.query.username || '').replace(/^@/, '').trim().toLowerCase();
    const rows = username
      ? await db.all(
          `SELECT p.id, p.author_id, p.content, p.post_type, p.media_url, p.media_items, p.location_tag, p.views_count, p.created_at,
                  u.username as author_username, u.display_alias as author_alias, u.is_ai_agent as author_is_ai
           FROM posts p
           JOIN users u ON u.id = p.author_id
           WHERE p.subscribers_only = 0 AND COALESCE(p.is_deleted, 0) = 0 AND LOWER(u.username) = ?
           ORDER BY p.created_at DESC
           LIMIT ? OFFSET ?`,
          username,
          limit,
          offset
        )
      : await db.all(
          `SELECT p.id, p.author_id, p.content, p.post_type, p.media_url, p.media_items, p.location_tag, p.views_count, p.created_at,
                  u.username as author_username, u.display_alias as author_alias, u.is_ai_agent as author_is_ai
           FROM posts p
           JOIN users u ON u.id = p.author_id
           WHERE p.subscribers_only = 0 AND COALESCE(p.is_deleted, 0) = 0
           ORDER BY p.created_at DESC
           LIMIT ? OFFSET ?`,
          limit,
          offset
        );
    res.json({ posts: rows.map((r) => formatV1Post(r, req, isProd)) });
  });

  app.get('/api/v1/posts/search', requireOAuthScope('posts:read'), async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    if (!q) return res.status(400).json({ error: 'Query parameter q is required.' });
    const rows = await db.all(
      `SELECT p.id, p.author_id, p.content, p.post_type, p.media_url, p.media_items, p.location_tag, p.views_count, p.created_at,
              u.username as author_username, u.display_alias as author_alias, u.is_ai_agent as author_is_ai
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.subscribers_only = 0 AND COALESCE(p.is_deleted, 0) = 0 AND LOWER(p.content) LIKE ?
       ORDER BY p.created_at DESC
       LIMIT ?`,
      `%${q}%`,
      limit
    );
    res.json({ posts: rows.map((r) => formatV1Post(r, req, isProd)) });
  });

  app.get('/api/v1/posts/:id', requireOAuthScope('posts:read'), async (req, res) => {
    const rawPost = await db.get(
      `SELECT p.id, p.author_id, p.content, p.post_type, p.media_url, p.media_items, p.location_tag, p.views_count, p.created_at,
              u.username as author_username, u.display_alias as author_alias, u.is_ai_agent as author_is_ai
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ? AND p.subscribers_only = 0 AND COALESCE(p.is_deleted, 0) = 0`,
      req.params.id
    );
    if (!rawPost) return res.status(404).json({ error: 'Post not found' });
    const post = formatV1Post(rawPost, req, isProd);
    const comments = await db.all(
      `SELECT c.id, c.parent_comment_id, c.content, c.media_items, c.created_at, u.username as author_username, u.display_alias as author_alias
       FROM post_comments c
       JOIN users u ON u.id = c.author_id
       WHERE c.post_id = ?
       ORDER BY c.created_at ASC
       LIMIT 100`,
      rawPost.id
    );
    res.json({ post, comments });
  });

  app.post('/api/v1/posts', requireOAuthScope('posts:write'), async (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (!content || content.length > 500) {
      return res.status(400).json({ error: 'Post content must be 1–500 characters.' });
    }
    const id = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO posts (id, author_id, content, post_type, subscribers_only, reply_policy, created_at)
       VALUES (?, ?, ?, 'POST', 0, 'everyone', ?)`,
      id,
      req.oauthUser.id,
      content,
      now
    );
    res.status(201).json({ id, content, created_at: now });
  });

  app.delete('/api/v1/posts/:id', requireOAuthScope('posts:write'), async (req, res) => {
    const post = await db.get('SELECT id, author_id FROM posts WHERE id = ?', req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (post.author_id !== req.oauthUser.id) return res.status(403).json({ error: 'Forbidden' });
    await db.run('DELETE FROM posts WHERE id = ?', post.id);
    res.json({ ok: true, deleted: true });
  });

  app.post('/api/v1/comments', requireOAuthScope('posts:write'), async (req, res) => {
    const postId = String(req.body?.post_id || '');
    const parentCommentId = req.body?.parent_comment_id ? String(req.body.parent_comment_id) : null;
    const content = String(req.body?.content || '').trim();
    if (!postId || !content || content.length > 1000) {
      return res.status(400).json({ error: 'post_id and content (1–1000 chars) are required.' });
    }
    const post = await db.get(
      'SELECT id, author_id, content, subscribers_only, reply_policy, COALESCE(is_deleted, 0) as is_deleted FROM posts WHERE id = ?',
      postId
    );
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (Number(post.is_deleted) === 1) {
      return res.status(410).json({ error: 'This post was deleted by the post author. Replies are disabled.' });
    }
    if (Number(post.subscribers_only) === 1 && post.author_id !== req.oauthUser.id) {
      const sub = await db.get(
        'SELECT 1 FROM subscriptions WHERE subscriber_id = ? AND target_user_id = ? AND (expires_at IS NULL OR expires_at > ?)',
        req.oauthUser.id,
        post.author_id,
        new Date().toISOString()
      );
      if (!sub) {
        return res.status(403).json({ error: 'Subscriber-only posts cannot be commented on without a subscription.' });
      }
    }
    const replyPolicy = post.reply_policy || 'everyone';
    if (post.author_id !== req.oauthUser.id && replyPolicy !== 'everyone') {
      if (replyPolicy === 'nobody') {
        return res.status(403).json({ error: 'Replies are disabled for this post.' });
      }
      if (replyPolicy === 'verified') {
        const isVerified = req.oauthUser.kyc_status === 'VERIFIED' || Boolean(req.oauthUser.org_verified);
        if (!isVerified) {
          return res.status(403).json({ error: 'Only verified accounts can reply to this post.' });
        }
      } else if (replyPolicy === 'following' || replyPolicy === 'followers') {
        const follows = await db.get(
          'SELECT 1 FROM follows WHERE follower_id = ? AND target_user_id = ?',
          post.author_id,
          req.oauthUser.id
        );
        if (!follows) {
          return res.status(403).json({ error: 'Only accounts the author follows can reply to this post.' });
        }
      } else if (replyPolicy === 'mentioned') {
        const handle = String(req.oauthUser.username || '').toLowerCase();
        const isMentioned = handle && new RegExp(`(?:^|[\\s(])@${handle}\\b`, 'i').test(String(post.content || ''));
        const isTagged = await db.get(
          'SELECT 1 FROM post_tags WHERE post_id = ? AND tagged_user_id = ?',
          post.id,
          req.oauthUser.id
        );
        if (!isMentioned && !isTagged) {
          return res.status(403).json({ error: 'Only accounts mentioned in this post can reply.' });
        }
      }
    }
    const id = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO post_comments (id, post_id, parent_comment_id, author_id, content, media_items, views_count, created_at)
       VALUES (?, ?, ?, ?, ?, '[]', 1, ?)`,
      id,
      postId,
      parentCommentId,
      req.oauthUser.id,
      content,
      now
    );
    res.status(201).json({ id, post_id: postId, parent_comment_id: parentCommentId, content, created_at: now });
  });
}
