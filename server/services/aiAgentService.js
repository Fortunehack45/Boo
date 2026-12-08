import crypto from 'node:crypto';
import { generateId } from '../utils/crypto.js';

const ENC_ALGO = 'aes-256-gcm';

function getEncryptionKey() {
  const secret =
    process.env.BOO_TOKEN_SECRET ||
    process.env.AEGIS_TOKEN_SECRET ||
    'dev-only-insecure-token-secret-change-in-prod';
  return crypto.createHash('sha256').update(`boo-ai-key:${secret}`).digest();
}

export function encryptApiKey(plainText) {
  const raw = String(plainText || '').trim();
  if (!raw) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ENC_ALGO, getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptApiKey(cipherText) {
  const raw = String(cipherText || '').trim();
  if (!raw) return '';
  const parts = raw.split(':');
  if (parts.length !== 3) return '';
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(ENC_ALGO, getEncryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function extractMentions(text) {
  const set = new Set();
  const matches = String(text || '').matchAll(/(?:^|[\s(])@([a-z0-9_]{3,24})/gi);
  for (const m of matches) {
    set.add(m[1].toLowerCase());
  }
  return Array.from(set);
}

export async function buildThreadContext(db, { postId, commentId = null }) {
  const post = await db.get(
    `SELECT p.id, p.author_id, p.content, p.post_type, p.subscribers_only, p.quoted_post_id, p.created_at,
            u.username as author_username, u.display_alias as author_alias
     FROM posts p
     JOIN users u ON u.id = p.author_id
     WHERE p.id = ?`,
    postId
  );
  if (!post) return null;

  let quotedPost = null;
  if (post.quoted_post_id) {
    quotedPost = await db.get(
      `SELECT p.id, p.content, p.subscribers_only, u.username as author_username, u.display_alias as author_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ?`,
      post.quoted_post_id
    );
  }

  const commentChain = [];
  let cursor = commentId;
  let hops = 0;
  while (cursor && hops < 15) {
    hops += 1;
    const row = await db.get(
      `SELECT c.id, c.parent_comment_id, c.author_id, c.content, c.created_at,
              u.username as author_username, u.display_alias as author_alias
       FROM post_comments c
       JOIN users u ON u.id = c.author_id
       WHERE c.id = ?`,
      cursor
    );
    if (!row) break;
    commentChain.unshift(row);
    cursor = row.parent_comment_id;
  }

  return { post, quotedPost, commentChain };
}

export async function buildBooPlatformContext(db, { queryText, postAuthorId, mentionedUsernames = [] }) {
  const stopWords = new Set(['the', 'and', 'for', 'are', 'but', 'not', 'you', 'this', 'that', 'with', 'what', 'when', 'where', 'who', 'why', 'how', 'from', 'have', 'has', 'about', 'can', 'will', 'just', 'like']);
  const keywords = Array.from(
    new Set(
      String(queryText || '')
        .toLowerCase()
        .replace(/@[a-z0-9_]+/g, ' ')
        .split(/[^a-z0-9_]+/)
        .filter((w) => w.length >= 3 && !stopWords.has(w))
    )
  ).slice(0, 4);

  const publicPosts = [];
  const seenIds = new Set();

  for (const kw of keywords) {
    const rows = await db.all(
      `SELECT p.id, p.content, p.created_at, u.username, u.display_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.subscribers_only = 0 AND LOWER(p.content) LIKE ?
       ORDER BY p.created_at DESC
       LIMIT 4`,
      `%${kw}%`
    );
    for (const r of rows) {
      if (!seenIds.has(r.id)) {
        seenIds.add(r.id);
        publicPosts.push(r);
      }
    }
  }

  if (postAuthorId) {
    const authorPosts = await db.all(
      `SELECT p.id, p.content, p.created_at, u.username, u.display_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.author_id = ? AND p.subscribers_only = 0
       ORDER BY p.created_at DESC
       LIMIT 5`,
      postAuthorId
    );
    for (const r of authorPosts) {
      if (!seenIds.has(r.id)) {
        seenIds.add(r.id);
        publicPosts.push(r);
      }
    }
  }

  if (publicPosts.length < 5) {
    const recent = await db.all(
      `SELECT p.id, p.content, p.created_at, u.username, u.display_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.subscribers_only = 0
       ORDER BY p.created_at DESC
       LIMIT 6`
    );
    for (const r of recent) {
      if (!seenIds.has(r.id)) {
        seenIds.add(r.id);
        publicPosts.push(r);
      }
    }
  }

  const profiles = [];
  for (const uname of mentionedUsernames.slice(0, 5)) {
    const u = await db.get(
      `SELECT username, display_alias, bio, city, kyc_status, is_organization, org_verified
       FROM users WHERE LOWER(username) = ?`,
      uname.toLowerCase()
    );
    if (u) profiles.push(u);
  }

  const trendingHashtags = await db.all(
    `SELECT tag, COUNT(*) as count
     FROM post_hashtags
     GROUP BY tag
     ORDER BY count DESC
     LIMIT 8`
  );

  return {
    recentPublicPosts: publicPosts.slice(0, 12),
    mentionedProfiles: profiles,
    trendingHashtags,
  };
}

function formatPromptMessages({ agent, threadContext, booContext, triggerText }) {
  const lines = [];
  if (threadContext?.post) {
    const p = threadContext.post;
    lines.push(`Post by ${p.author_alias} (@${p.author_username}):`);
    lines.push(p.subscribers_only ? '[Subscriber-only post]' : (p.content || '[Media post]'));
  }
  if (threadContext?.quotedPost) {
    const q = threadContext.quotedPost;
    lines.push('');
    lines.push(`Quoted post by ${q.author_alias} (@${q.author_username}):`);
    lines.push(q.subscribers_only ? '[Subscriber-only post]' : (q.content || '[Media post]'));
  }
  if (threadContext?.commentChain?.length) {
    lines.push('');
    lines.push('Conversation thread:');
    for (const c of threadContext.commentChain) {
      lines.push(`- ${c.author_alias} (@${c.author_username}): ${c.content || '[Media]'}`);
    }
  }
  if (booContext) {
    lines.push('');
    lines.push('Public Boo Platform Data (only public posts & profiles):');
    if (booContext.trendingHashtags?.length) {
      lines.push(`Trending hashtags: ${booContext.trendingHashtags.map((h) => `#${h.tag}`).join(', ')}`);
    }
    if (booContext.mentionedProfiles?.length) {
      for (const prof of booContext.mentionedProfiles) {
        lines.push(`Profile @${prof.username} (${prof.display_alias}): ${prof.bio || 'No bio'} | City: ${prof.city}`);
      }
    }
    if (booContext.recentPublicPosts?.length) {
      for (const rp of booContext.recentPublicPosts) {
        lines.push(`Public post by @${rp.username}: ${(rp.content || '').slice(0, 220)}`);
      }
    }
  }
  lines.push('');
  lines.push(`Current message tagging you: ${triggerText}`);
  lines.push('Reply naturally and conversationally like a real person commenting on Boo (under 800 characters, no robotic disclaimers).');

  const systemPrompt =
    agent.system_prompt?.trim() ||
    'You are a helpful AI on Boo. Reply naturally, concisely, and directly like a real person commenting under a post.';

  return { systemPrompt, userPrompt: lines.join('\n') };
}

export async function invokeAiAgent(agent, { threadContext, booContext, triggerText, eventPayload, webhookSecret = '' }) {
  const start = Date.now();
  if (agent.mode === 'webhook') {
    if (!agent.webhook_url) {
      throw new Error('Webhook URL is not configured for this AI agent.');
    }
    const body = JSON.stringify(eventPayload);
    const sig = crypto
      .createHmac('sha256', webhookSecret || agent.id)
      .update(body)
      .digest('hex');

    const res = await fetch(agent.webhook_url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Boo-Event': 'mention',
        'X-Boo-Signature': `sha256=${sig}`,
      },
      body,
      signal: AbortSignal.timeout(55000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Webhook returned HTTP ${res.status}: ${errText.slice(0, 160)}`);
    }
    const json = await res.json();
    const replyText = String(json.reply || json.text || json.content || '').trim();
    if (!replyText) {
      throw new Error('Webhook response did not include a non-empty "reply" field.');
    }
    return { replyText: replyText.slice(0, 1000), latencyMs: Date.now() - start };
  }

  // LLM mode
  const apiKey = decryptApiKey(agent.api_key_encrypted);
  if (!apiKey && agent.provider !== 'custom') {
    throw new Error('No LLM API key is configured for this AI agent.');
  }

  const { systemPrompt, userPrompt } = formatPromptMessages({
    agent,
    threadContext,
    booContext,
    triggerText,
  });

  if (agent.provider === 'gemini') {
    const model = !agent.model || agent.model === 'gemini-2.0-flash' ? 'gemini-3.8-flash' : agent.model;
    const base = agent.api_base_url
      ? agent.api_base_url.replace(/\/+$/, '')
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const url = base.includes('?') ? `${base}&key=${encodeURIComponent(apiKey)}` : `${base}?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { maxOutputTokens: 450, temperature: 0.7, thinkingConfig: { thinkingBudget: 0 } },
      }),
      signal: AbortSignal.timeout(55000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
    }
    const text =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
    if (!text) throw new Error('Gemini returned an empty response.');
    return { replyText: text.slice(0, 1000), latencyMs: Date.now() - start };
  }

  if (agent.provider === 'anthropic') {
    const model = agent.model || 'claude-3-5-sonnet-latest';
    const endpoint = agent.api_base_url
      ? agent.api_base_url.replace(/\/+$/, '')
      : 'https://api.anthropic.com/v1/messages';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        max_tokens: 450,
      }),
      signal: AbortSignal.timeout(55000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Claude HTTP ${res.status}`);
    }
    const text = Array.isArray(data?.content)
      ? data.content.map((c) => c?.text || '').join('').trim()
      : '';
    if (!text) throw new Error('Claude returned an empty response.');
    return { replyText: text.slice(0, 1000), latencyMs: Date.now() - start };
  }

  // OpenAI (ChatGPT), DeepSeek, xAI (Grok), or Custom OpenAI-compatible endpoint
  let endpoint = 'https://api.openai.com/v1/chat/completions';
  let defaultModel = 'gpt-4o-mini';
  if (agent.provider === 'xai') {
    endpoint = 'https://api.x.ai/v1/chat/completions';
    defaultModel = 'grok-2-latest';
  } else if (agent.provider === 'deepseek') {
    endpoint = 'https://api.deepseek.com/chat/completions';
    defaultModel = 'deepseek-chat';
  } else if (agent.provider === 'custom') {
    if (!agent.api_base_url) {
      throw new Error('Endpoint URL is required for Custom AI provider.');
    }
    const base = agent.api_base_url.replace(/\/+$/, '');
    endpoint = base.endsWith('/chat/completions') || base.endsWith('/completions') || base.endsWith('/generate')
      ? base
      : `${base}/chat/completions`;
  }
  if (agent.provider !== 'custom' && agent.api_base_url) {
    const base = agent.api_base_url.replace(/\/+$/, '');
    endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: agent.model || defaultModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: 450,
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(55000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `LLM API HTTP ${res.status}`);
  }
  const text = String(
    data?.choices?.[0]?.message?.content ||
      data?.reply ||
      data?.output_text ||
      data?.text ||
      ''
  ).trim();
  if (!text) throw new Error('LLM API returned an empty response.');
  return { replyText: text.slice(0, 1000), latencyMs: Date.now() - start };
}

export async function processAiMentions(db, { postId, commentId = null, content, requester }) {
  const mentions = extractMentions(content);
  if (mentions.length === 0 || !requester) return [];
  if (Number(requester.is_ai_agent) === 1) return [];

  const placeholders = mentions.map(() => '?').join(', ');
  const agents = await db.all(
    `SELECT a.*, u.username as bot_username, u.display_alias as bot_alias,
            app.webhook_secret as app_webhook_secret
     FROM ai_agents a
     JOIN users u ON u.id = a.bot_user_id
     LEFT JOIN developer_apps app ON app.id = a.app_id
     WHERE a.is_active = 1 AND LOWER(u.username) IN (${placeholders})`,
    ...mentions
  );
  if (agents.length === 0) return [];

  const threadContext = await buildThreadContext(db, { postId, commentId });
  if (!threadContext) return [];

  const results = [];
  for (const agent of agents) {
    if (agent.bot_user_id === requester.id) continue;
    if (!commentId && Number(agent.reply_in_posts) === 0) continue;
    if (commentId && Number(agent.reply_in_comments) === 0) continue;

    const logId = generateId();
    const now = new Date().toISOString();
    try {
      const booContext =
        Number(agent.allow_boo_context) === 1
          ? await buildBooPlatformContext(db, {
              queryText: content,
              postAuthorId: threadContext.post.author_id,
              mentionedUsernames: mentions,
            })
          : null;

      const eventPayload = {
        event: 'mention',
        agent: { id: agent.id, username: agent.bot_username },
        requester: { id: requester.id, username: requester.username, display_alias: requester.display_alias },
        trigger: { post_id: postId, comment_id: commentId, content },
        thread: threadContext,
        ...(booContext ? { boo_context: booContext } : {}),
      };

      const { replyText, latencyMs } = await invokeAiAgent(agent, {
        threadContext,
        booContext,
        triggerText: content,
        eventPayload,
        webhookSecret: agent.app_webhook_secret || '',
      });

      const replyId = generateId();
      const replyCreatedAt = new Date().toISOString();
      await db.run(
        `INSERT INTO post_comments (id, post_id, parent_comment_id, author_id, content, media_items, views_count, created_at)
         VALUES (?, ?, ?, ?, ?, '[]', 1, ?)`,
        replyId,
        postId,
        commentId || null,
        agent.bot_user_id,
        replyText,
        replyCreatedAt
      );

      await db.run(
        `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
         VALUES (?, ?, ?, 'REPLY', ?, ?, ?, 0, ?)`,
        generateId(),
        requester.id,
        agent.bot_user_id,
        `${agent.bot_alias} replied`,
        replyText.slice(0, 120),
        postId,
        replyCreatedAt
      );

      await db.run(
        `INSERT INTO ai_invocation_logs (id, agent_id, trigger_post_id, trigger_comment_id, requester_id, reply_comment_id, status, error_message, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'success', '', ?, ?)`,
        logId,
        agent.id,
        postId,
        commentId,
        requester.id,
        replyId,
        latencyMs,
        now
      );
      results.push({ agentId: agent.id, replyId, status: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await db.run(
        `INSERT INTO ai_invocation_logs (id, agent_id, trigger_post_id, trigger_comment_id, requester_id, reply_comment_id, status, error_message, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'error', ?, 0, ?)`,
        logId,
        agent.id,
        postId,
        commentId,
        requester.id,
        msg.slice(0, 400),
        now
      );
      results.push({ agentId: agent.id, status: 'error', error: msg });
    }
  }
  return results;
}
