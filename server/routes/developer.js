import crypto from 'node:crypto';
import { z } from 'zod';
import { generateId, verifySecret } from '../utils/crypto.js';
import {
  buildBooPlatformContext,
  encryptApiKey,
  invokeAiAgent,
} from '../services/aiAgentService.js';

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
    await db.get('SELECT reply_in_collabs, reply_in_quotes, allow_web_search, only_verified_users, allow_user_location FROM ai_agents LIMIT 1');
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

export function registerDeveloperRoutes(app, db, { requireAuth }) {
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
              a.allow_boo_context, a.allow_web_search, a.only_verified_users, a.allow_user_location, a.created_at,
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
        created_at: a.created_at,
      })),
      logs,
    });
  });

  // ── Developer Portal: Create App ────────────────────────────────────────────
  app.post('/api/developer/apps', requireAuth, async (req, res) => {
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
      websiteUrl,
      clientId,
      sha256(clientSecret),
      JSON.stringify(redirectUris),
      scopes,
      webhookUrl,
      webhookSecret,
      now
    );

    res.status(201).json({
      app: {
        id,
        name,
        description,
        website_url: websiteUrl,
        client_id: clientId,
        redirect_uris: redirectUris,
        scopes,
        webhook_url: webhookUrl,
        webhook_secret: webhookSecret,
        is_active: true,
        created_at: now,
      },
      client_secret: clientSecret,
    });
  });

  app.patch('/api/developer/apps/:id', requireAuth, async (req, res) => {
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
    if (d.name !== undefined) await db.run('UPDATE developer_apps SET name = ? WHERE id = ?', d.name, existing.id);
    if (d.description !== undefined) await db.run('UPDATE developer_apps SET description = ? WHERE id = ?', d.description, existing.id);
    if (d.websiteUrl !== undefined) await db.run('UPDATE developer_apps SET website_url = ? WHERE id = ?', d.websiteUrl, existing.id);
    if (d.redirectUris !== undefined) await db.run('UPDATE developer_apps SET redirect_uris = ? WHERE id = ?', JSON.stringify(d.redirectUris), existing.id);
    if (d.scopes !== undefined) await db.run('UPDATE developer_apps SET scopes = ? WHERE id = ?', d.scopes, existing.id);
    if (d.webhookUrl !== undefined) await db.run('UPDATE developer_apps SET webhook_url = ? WHERE id = ?', d.webhookUrl, existing.id);
    if (d.isActive !== undefined) await db.run('UPDATE developer_apps SET is_active = ? WHERE id = ?', d.isActive ? 1 : 0, existing.id);

    res.json({ ok: true });
  });

  app.post('/api/developer/apps/:id/rotate-secret', requireAuth, async (req, res) => {
    const existing = await db.get('SELECT id, owner_id FROM developer_apps WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: 'App not found' });
    if (existing.owner_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    const nextSecret = randomToken('boo_sec_', 24);
    await db.run('UPDATE developer_apps SET client_secret_hash = ? WHERE id = ?', sha256(nextSecret), existing.id);
    res.json({ client_secret: nextSecret });
  });

  app.post('/api/developer/apps/:id/personal-token', requireAuth, async (req, res) => {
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
  app.post('/api/developer/ai-agents', requireAuth, async (req, res) => {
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
    if (d.mode === 'webhook' && !/^https?:\/\/.+/i.test(d.webhookUrl)) {
      return res.status(400).json({ error: 'A valid https:// webhook URL is required for Webhook mode.' });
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
       (id, app_id, bot_user_id, owner_id, mode, provider, model, api_base_url, api_key_encrypted, system_prompt, webhook_url, is_active, reply_in_posts, reply_in_comments, reply_in_collabs, reply_in_quotes, allow_boo_context, allow_web_search, only_verified_users, allow_user_location, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      d.appId || null,
      botUserId,
      req.user.id,
      d.mode,
      d.provider,
      d.model,
      d.apiBaseUrl,
      encryptedKey,
      d.systemPrompt,
      d.webhookUrl,
      d.replyInPosts ? 1 : 0,
      d.replyInComments ? 1 : 0,
      d.replyInCollabs ? 1 : 0,
      d.replyInQuotes ? 1 : 0,
      d.allowBooContext ? 1 : 0,
      d.allowWebSearch ? 1 : 0,
      d.onlyVerifiedUsers ? 1 : 0,
      d.allowUserLocation ? 1 : 0,
      now
    );

    await db.run('UPDATE users SET is_ai_agent = 1 WHERE id = ?', botUserId);

    res.status(201).json({ id, bot_user_id: botUserId, created_at: now });
  });

  app.patch('/api/developer/ai-agents/:id', requireAuth, async (req, res) => {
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
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid AI agent update' });

    const d = parsed.data;
    if (d.mode !== undefined) await db.run('UPDATE ai_agents SET mode = ? WHERE id = ?', d.mode, existing.id);
    if (d.provider !== undefined) await db.run('UPDATE ai_agents SET provider = ? WHERE id = ?', d.provider, existing.id);
    if (d.model !== undefined) await db.run('UPDATE ai_agents SET model = ? WHERE id = ?', d.model, existing.id);
    if (d.apiBaseUrl !== undefined) await db.run('UPDATE ai_agents SET api_base_url = ? WHERE id = ?', d.apiBaseUrl, existing.id);
    if (d.apiKey) await db.run('UPDATE ai_agents SET api_key_encrypted = ? WHERE id = ?', encryptApiKey(d.apiKey), existing.id);
    if (d.systemPrompt !== undefined) await db.run('UPDATE ai_agents SET system_prompt = ? WHERE id = ?', d.systemPrompt, existing.id);
    if (d.webhookUrl !== undefined) await db.run('UPDATE ai_agents SET webhook_url = ? WHERE id = ?', d.webhookUrl, existing.id);
    if (d.isActive !== undefined) await db.run('UPDATE ai_agents SET is_active = ? WHERE id = ?', d.isActive ? 1 : 0, existing.id);
    if (d.replyInPosts !== undefined) await db.run('UPDATE ai_agents SET reply_in_posts = ? WHERE id = ?', d.replyInPosts ? 1 : 0, existing.id);
    if (d.replyInComments !== undefined) await db.run('UPDATE ai_agents SET reply_in_comments = ? WHERE id = ?', d.replyInComments ? 1 : 0, existing.id);
    if (d.replyInCollabs !== undefined) await db.run('UPDATE ai_agents SET reply_in_collabs = ? WHERE id = ?', d.replyInCollabs ? 1 : 0, existing.id);
    if (d.replyInQuotes !== undefined) await db.run('UPDATE ai_agents SET reply_in_quotes = ? WHERE id = ?', d.replyInQuotes ? 1 : 0, existing.id);
    if (d.allowBooContext !== undefined) await db.run('UPDATE ai_agents SET allow_boo_context = ? WHERE id = ?', d.allowBooContext ? 1 : 0, existing.id);
    if (d.allowWebSearch !== undefined) await db.run('UPDATE ai_agents SET allow_web_search = ? WHERE id = ?', d.allowWebSearch ? 1 : 0, existing.id);
    if (d.onlyVerifiedUsers !== undefined) await db.run('UPDATE ai_agents SET only_verified_users = ? WHERE id = ?', d.onlyVerifiedUsers ? 1 : 0, existing.id);
    if (d.allowUserLocation !== undefined) await db.run('UPDATE ai_agents SET allow_user_location = ? WHERE id = ?', d.allowUserLocation ? 1 : 0, existing.id);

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

  app.post('/api/developer/ai-agents/:id/test', requireAuth, async (req, res) => {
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
      const booContext =
        Number(agent.allow_boo_context) === 1
          ? await buildBooPlatformContext(db, {
              queryText: prompt,
              postAuthorId: agent.bot_user_id,
              mentionedUsernames: [],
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

  app.post('/api/oauth/approve', requireAuth, async (req, res) => {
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
    const appRow = await db.get('SELECT * FROM developer_apps WHERE client_id = ? AND is_active = 1', d.client_id);
    if (!appRow) return res.status(404).json({ error: 'Application not found.' });

    const allowedUris = safeParseJsonArray(appRow.redirect_uris);
    if (!allowedUris.includes(d.redirect_uri)) {
      return res.status(400).json({ error: 'redirect_uri is not registered for this application.' });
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
      d.scope || 'profile:read',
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

  app.post('/api/oauth/token', async (req, res) => {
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
        if (computed !== authCode.code_challenge) {
          return res.status(400).json({ error: 'invalid_code_verifier' });
        }
      } else {
        if (!clientSecret || sha256(clientSecret) !== appRow.client_secret_hash) {
          return res.status(401).json({ error: 'invalid_client_secret' });
        }
      }

      const now = new Date().toISOString();
      await db.run('UPDATE oauth_authorization_codes SET used_at = ? WHERE code = ?', now, code);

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
      if (!clientSecret || sha256(clientSecret) !== appRow.client_secret_hash) {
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
      await db.run('UPDATE oauth_tokens SET revoked_at = ? WHERE id = ?', now, existing.id);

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

  app.post('/api/oauth/revoke', async (req, res) => {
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
    const user = await db.get(
      `SELECT id, username, display_alias, bio, city, avatar_url, kyc_status, is_organization, org_verified, is_ai_agent, created_at
       FROM users WHERE LOWER(username) = ?`,
      uname
    );
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user });
  });

  app.get('/api/v1/posts/search', requireOAuthScope('posts:read'), async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    if (!q) return res.status(400).json({ error: 'Query parameter q is required.' });
    const posts = await db.all(
      `SELECT p.id, p.author_id, p.content, p.post_type, p.created_at,
              u.username as author_username, u.display_alias as author_alias, u.is_ai_agent as author_is_ai
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.subscribers_only = 0 AND LOWER(p.content) LIKE ?
       ORDER BY p.created_at DESC
       LIMIT ?`,
      `%${q}%`,
      limit
    );
    res.json({ posts });
  });

  app.get('/api/v1/posts/:id', requireOAuthScope('posts:read'), async (req, res) => {
    const post = await db.get(
      `SELECT p.id, p.author_id, p.content, p.post_type, p.created_at,
              u.username as author_username, u.display_alias as author_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ? AND p.subscribers_only = 0`,
      req.params.id
    );
    if (!post) return res.status(404).json({ error: 'Post not found' });
    const comments = await db.all(
      `SELECT c.id, c.parent_comment_id, c.content, c.created_at, u.username as author_username, u.display_alias as author_alias
       FROM post_comments c
       JOIN users u ON u.id = c.author_id
       WHERE c.post_id = ?
       ORDER BY c.created_at ASC
       LIMIT 100`,
      post.id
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
    const post = await db.get('SELECT id FROM posts WHERE id = ?', postId);
    if (!post) return res.status(404).json({ error: 'Post not found' });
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
