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
    `SELECT p.id, p.author_id, p.content, p.post_type, p.collab_user_id, p.collab_user_ids_json, p.subscribers_only, p.quoted_post_id, p.quoted_comment_id, p.created_at,
            u.username as author_username, u.display_alias as author_alias
     FROM posts p
     JOIN users u ON u.id = p.author_id
     WHERE p.id = ?`,
    postId
  );
  if (!post) return null;

  let quotedPost = null;
  let quotedPostComments = [];
  if (post.quoted_post_id) {
    quotedPost = await db.get(
      `SELECT p.id, p.content, p.subscribers_only, u.username as author_username, u.display_alias as author_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ?`,
      post.quoted_post_id
    );
    if (quotedPost && !quotedPost.subscribers_only) {
      quotedPostComments = await db.all(
        `SELECT c.id, c.parent_comment_id, c.content, c.created_at,
                u.username as author_username, u.display_alias as author_alias
         FROM post_comments c
         JOIN users u ON u.id = c.author_id
         WHERE c.post_id = ?
         ORDER BY c.created_at ASC
         LIMIT 25`,
        quotedPost.id
      );
    }
  }

  let quotedComment = null;
  let quotedCommentPost = null;
  if (post.quoted_comment_id) {
    quotedComment = await db.get(
      `SELECT c.id, c.post_id, c.content, c.created_at,
              u.username as author_username, u.display_alias as author_alias
       FROM post_comments c
       JOIN users u ON u.id = c.author_id
       WHERE c.id = ?`,
      post.quoted_comment_id
    );
    if (quotedComment) {
      quotedCommentPost = await db.get(
        `SELECT p.id, p.content, p.subscribers_only, u.username as author_username, u.display_alias as author_alias
         FROM posts p
         JOIN users u ON u.id = p.author_id
         WHERE p.id = ?`,
        quotedComment.post_id
      );
    }
  }

  const allComments = !post.subscribers_only
    ? await db.all(
        `SELECT c.id, c.parent_comment_id, c.author_id, c.content, c.created_at,
                u.username as author_username, u.display_alias as author_alias
         FROM post_comments c
         JOIN users u ON u.id = c.author_id
         WHERE c.post_id = ?
         ORDER BY c.created_at ASC
         LIMIT 40`,
        postId
      )
    : [];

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

  return {
    post,
    quotedPost,
    quotedPostComments,
    quotedComment,
    quotedCommentPost,
    allComments,
    commentChain,
  };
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

export async function fetchLiveWebContext(queryText) {
  const cleanQuery = String(queryText || '')
    .replace(/@[a-z0-9_]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!cleanQuery) return null;

  const news = [];
  let instantSummary = '';

  await Promise.allSettled([
    (async () => {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQuery)}&hl=en-US&gl=US&ceid=US:en`;
      const res = await fetch(rssUrl, { signal: AbortSignal.timeout(2000) });
      if (!res.ok) return;
      const xml = await res.text();
      const itemMatches = xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?(?:<pubDate>([\s\S]*?)<\/pubDate>)?[\s\S]*?<\/item>/gi);
      for (const m of itemMatches) {
        const title = String(m[1] || '').replace(/<[^>]+>/g, '').trim();
        const pubDate = String(m[2] || '').trim();
        if (title) news.push({ title, pubDate });
        if (news.length >= 6) break;
      }
    })(),
    (async () => {
      const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`;
      const res = await fetch(ddgUrl, { signal: AbortSignal.timeout(2000) });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json?.AbstractText) {
        instantSummary = String(json.AbstractText).slice(0, 400);
      } else if (Array.isArray(json?.RelatedTopics) && json.RelatedTopics[0]?.Text) {
        instantSummary = String(json.RelatedTopics[0].Text).slice(0, 400);
      }
    })(),
  ]);

  if (!instantSummary && news.length === 0) return null;
  return {
    fetchedAt: new Date().toISOString(),
    instantSummary,
    newsHeadlines: news,
  };
}

const geoIpCache = new Map();

function extractClientIp(req) {
  if (!req) return '';
  const xff = String(req.headers?.['x-forwarded-for'] || '');
  const first = xff.split(',')[0]?.trim() || String(req.headers?.['x-real-ip'] || req.ip || '').trim();
  return first.replace(/^::ffff:/, '');
}

function isPrivateOrLocalIp(ip) {
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip)) return true;
  if (/^(fc|fd|fe80):/i.test(ip)) return true;
  return false;
}

export function extractRequestGeoHints(req) {
  if (!req) return null;
  const h = req.headers || {};
  const decodeHdr = (v) => {
    const s = String(v || '').trim();
    if (!s) return '';
    try {
      return decodeURIComponent(s).trim();
    } catch {
      return s;
    }
  };
  const rawLat = Number(h['x-boo-approx-lat']);
  const rawLng = Number(h['x-boo-approx-lng']);
  const approxLat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? Number(rawLat.toFixed(2)) : null;
  const approxLng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? Number(rawLng.toFixed(2)) : null;
  const city = decodeHdr(h['x-vercel-ip-city'] || h['cf-ipcity']);
  const region = decodeHdr(h['x-vercel-ip-country-region'] || h['cf-region']);
  const country = decodeHdr(h['x-vercel-ip-country'] || h['cf-ipcountry']);
  const ip = extractClientIp(req);
  return { approxLat, approxLng, city, region, country, ip };
}

export async function resolveApproxLocation(geoHints) {
  if (!geoHints) return null;
  let { approxLat, approxLng, city, region, country, ip } = geoHints;

  // Priority 1: Coarse device coordinates (~1km box) reverse-geocoded to city/state/country (avoids mobile ISP IP routing to wrong cities)
  if (approxLat !== null && approxLng !== null) {
    const coordKey = `${approxLat},${approxLng}`;
    const cachedCoord = geoIpCache.get(coordKey);
    if (cachedCoord && Date.now() - cachedCoord.ts < 30 * 60_000) {
      return cachedCoord.label;
    }
    try {
      const revResp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(approxLat)}&lon=${encodeURIComponent(approxLng)}&zoom=10&addressdetails=1&accept-language=en`,
        {
          signal: AbortSignal.timeout(2000),
          headers: { 'User-Agent': 'BooSocial/1.0 (+https://boo.ng)', Accept: 'application/json' },
        }
      );
      if (revResp.ok) {
        const revData = await revResp.json().catch(() => null);
        const addr = revData?.address || {};
        const revCity = addr.city || addr.town || addr.village || addr.municipality || addr.county || '';
        const revState = addr.state && addr.state !== revCity ? addr.state : '';
        const revCountry = addr.country && addr.country !== revCity && addr.country !== revState ? addr.country : '';
        const coordLabel = [revCity, revState, revCountry].filter(Boolean).join(', ').trim();
        if (coordLabel) {
          geoIpCache.set(coordKey, { ts: Date.now(), label: coordLabel });
          return coordLabel;
        }
      }
    } catch {
      // Fall through to Photon reverse / IP geolocation
    }
    try {
      const phResp = await fetch(
        `https://photon.komoot.io/reverse?lat=${encodeURIComponent(approxLat)}&lon=${encodeURIComponent(approxLng)}&lang=en`,
        {
          signal: AbortSignal.timeout(1800),
          headers: { Accept: 'application/json' },
        }
      );
      if (phResp.ok) {
        const phData = await phResp.json().catch(() => null);
        const props = phData?.features?.[0]?.properties || {};
        const revCity = props.city || props.town || props.village || props.county || props.name || '';
        const revState = props.state && props.state !== revCity ? props.state : '';
        const revCountry = props.country && props.country !== revCity && props.country !== revState ? props.country : '';
        const coordLabel = [revCity, revState, revCountry].filter(Boolean).join(', ').trim();
        if (coordLabel) {
          geoIpCache.set(coordKey, { ts: Date.now(), label: coordLabel });
          return coordLabel;
        }
      }
    } catch {
      // Fall through to IP/edge geolocation
    }
  }

  // Priority 2: Edge / IP geolocation fallback
  if (!city && ip && !isPrivateOrLocalIp(ip)) {
    const cached = geoIpCache.get(ip);
    if (cached && Date.now() - cached.ts < 30 * 60_000) {
      return cached.label;
    }
    try {
      const resp = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,city,region,country`, {
        signal: AbortSignal.timeout(1600),
        headers: { Accept: 'application/json' },
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        if (data?.success) {
          city = city || String(data.city || '').trim();
          region = region || String(data.region || '').trim();
          country = country || String(data.country || '').trim();
        }
      }
    } catch {
      // ignore timeout/network failure
    }
  }
  const label = [city, region, country].filter(Boolean).join(', ').trim();
  if (label && ip && !isPrivateOrLocalIp(ip)) {
    geoIpCache.set(ip, { ts: Date.now(), label });
    if (geoIpCache.size > 400) {
      const oldest = geoIpCache.keys().next().value;
      if (oldest) geoIpCache.delete(oldest);
    }
  }
  return label || null;
}

function formatPromptMessages({ agent, threadContext, booContext, liveWebContext, approxUserLocation = null, triggerText }) {
  const lines = [];
  lines.push(`Current UTC Date/Time: ${new Date().toISOString()}`);
  lines.push(`Your Boo account: @${agent.bot_username}`);
  if (threadContext?.post) {
    const p = threadContext.post;
    lines.push('');
    lines.push(`=== TARGET POST YOU ARE REPLYING TO (Post ID: ${p.id}, by ${p.author_alias} @${p.author_username}) ===`);
    lines.push(p.subscribers_only ? '[Subscriber-only post]' : (p.content || '[Media post]'));
  }
  if (threadContext?.quotedPost) {
    const q = threadContext.quotedPost;
    lines.push('');
    lines.push(`=== QUOTED POST (the user above quoted this post by ${q.author_alias} @${q.author_username}) ===`);
    lines.push(q.subscribers_only ? '[Subscriber-only post]' : (q.content || '[Media post]'));
    if (threadContext?.quotedPostComments?.length) {
      lines.push('Comments on the quoted post:');
      for (const qc of threadContext.quotedPostComments) {
        lines.push(`- ${qc.author_alias} (@${qc.author_username}): ${qc.content || '[Media]'}`);
      }
    }
  }
  if (threadContext?.quotedComment) {
    const qc = threadContext.quotedComment;
    lines.push('');
    lines.push(`=== QUOTED COMMENT/REPLY (the user above quoted this reply by ${qc.author_alias} @${qc.author_username}) ===`);
    lines.push(qc.content || '[Media]');
    if (threadContext?.quotedCommentPost && !threadContext.quotedCommentPost.subscribers_only) {
      lines.push(`(Original post by @${threadContext.quotedCommentPost.author_username}: ${threadContext.quotedCommentPost.content || '[Media post]'})`);
    }
  }
  if (threadContext?.allComments?.length) {
    lines.push('');
    lines.push('=== FULL COMMENT SECTION ON TARGET POST ===');
    for (const c of threadContext.allComments) {
      lines.push(`- ${c.author_alias} (@${c.author_username}): ${c.content || '[Media]'}`);
    }
  }
  if (threadContext?.commentChain?.length) {
    lines.push('');
    lines.push('=== DIRECT REPLY CHAIN LEADING TO THIS TRIGGER ===');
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
  if (liveWebContext) {
    lines.push('');
    lines.push(`Live Internet & Real-Time News (fetched ${liveWebContext.fetchedAt}):`);
    if (liveWebContext.instantSummary) {
      lines.push(`Summary: ${liveWebContext.instantSummary}`);
    }
    for (const item of liveWebContext.newsHeadlines || []) {
      lines.push(`- ${item.title}${item.pubDate ? ` (${item.pubDate})` : ''}`);
    }
  }
  if (approxUserLocation) {
    lines.push('');
    lines.push(
      `Requesting user's approximate real-time location (use for personalized local context only — for user privacy, only ever refer to approximate city/region/country, never exact address or coordinates): ${approxUserLocation}`
    );
  } else {
    lines.push('');
    lines.push(
      `Requesting user's location: Unknown / unavailable. Do NOT guess, assume, or fabricate the user's location. If the user asks about their location or needs a location-specific answer, clearly state that you don't know their location.`
    );
  }
  lines.push('');
  lines.push(`Trigger message: ${triggerText}`);
  lines.push('Reply naturally and conversationally to the TARGET POST/COMMENT above (under 800 characters). If the message is not meaningful and does not warrant a reply, respond with exactly [NO_REPLY].');

  const systemPrompt =
    agent.system_prompt?.trim() ||
    'You are a helpful AI on Boo. Reply naturally, concisely, and directly like a real person commenting under a post.';

  return { systemPrompt, userPrompt: lines.join('\n') };
}

export async function invokeAiAgent(agent, { threadContext, booContext, liveWebContext = null, approxUserLocation = null, triggerText, eventPayload, webhookSecret = '' }) {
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
      signal: AbortSignal.timeout(180000),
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
    liveWebContext,
    approxUserLocation,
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
        tools: [{ google_search: {} }],
        generationConfig: { maxOutputTokens: 450, temperature: 0.7, thinkingConfig: { thinkingBudget: 0 } },
      }),
      signal: AbortSignal.timeout(180000),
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
      signal: AbortSignal.timeout(180000),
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

  // OpenAI (ChatGPT), DeepSeek, xAI (Grok), Groq, or Custom OpenAI-compatible endpoint
  let endpoint = 'https://api.openai.com/v1/chat/completions';
  let defaultModel = 'gpt-4o-mini';
  if (agent.provider === 'xai') {
    endpoint = 'https://api.x.ai/v1/chat/completions';
    defaultModel = 'grok-2-latest';
  } else if (agent.provider === 'groq') {
    endpoint = 'https://api.groq.com/openai/v1/chat/completions';
    defaultModel = 'openai/gpt-oss-120b';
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

  const resolvedModel =
    agent.provider === 'groq' && (!agent.model || agent.model === 'llama-3.3-70b-versatile')
      ? defaultModel
      : (agent.model || defaultModel);

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: resolvedModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: agent.provider === 'groq' ? 1024 : 450,
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(180000),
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

export async function processAiMentions(db, { postId, commentId = null, content, requester, quotedPostId = null, quotedCommentId = null, geoHints = null }) {
  const mentions = extractMentions(content);
  if (!requester) return [];
  if (Number(requester.is_ai_agent) === 1) return [];

  const threadContext = await buildThreadContext(db, { postId, commentId });
  if (!threadContext) return [];

  const quotedAuthorIds = new Set();
  if (quotedPostId && threadContext.quotedPost?.id === quotedPostId) {
    const qpRow = await db.get('SELECT author_id FROM posts WHERE id = ?', quotedPostId);
    if (qpRow?.author_id) quotedAuthorIds.add(qpRow.author_id);
  }
  if (quotedCommentId) {
    const qcRow = await db.get('SELECT author_id FROM post_comments WHERE id = ?', quotedCommentId);
    if (qcRow?.author_id) quotedAuthorIds.add(qcRow.author_id);
  }

  const collabUserIds = new Set();
  if (threadContext.post?.post_type === 'COLLAB') {
    if (threadContext.post.collab_user_id) collabUserIds.add(threadContext.post.collab_user_id);
    if (threadContext.post.collab_user_ids_json) {
      try {
        const parsed = JSON.parse(threadContext.post.collab_user_ids_json);
        if (Array.isArray(parsed)) {
          for (const cid of parsed) {
            if (cid) collabUserIds.add(String(cid));
          }
        }
      } catch {
        // ignore invalid JSON
      }
    }
  }

  if (mentions.length === 0 && quotedAuthorIds.size === 0 && collabUserIds.size === 0) return [];

  const agentMap = new Map();
  if (mentions.length > 0) {
    const placeholders = mentions.map(() => '?').join(', ');
    const mentionedAgents = await db.all(
      `SELECT a.*, u.username as bot_username, u.display_alias as bot_alias,
              app.webhook_secret as app_webhook_secret
       FROM ai_agents a
       JOIN users u ON u.id = a.bot_user_id
       LEFT JOIN developer_apps app ON app.id = a.app_id
       WHERE a.is_active = 1 AND LOWER(u.username) IN (${placeholders})`,
      ...mentions
    );
    for (const a of mentionedAgents) agentMap.set(a.id, a);
  }
  const extraBotUserIds = [...new Set([...quotedAuthorIds, ...collabUserIds])];
  if (extraBotUserIds.length > 0) {
    const qPh = extraBotUserIds.map(() => '?').join(', ');
    const extraAgents = await db.all(
      `SELECT a.*, u.username as bot_username, u.display_alias as bot_alias,
              app.webhook_secret as app_webhook_secret
       FROM ai_agents a
       JOIN users u ON u.id = a.bot_user_id
       LEFT JOIN developer_apps app ON app.id = a.app_id
       WHERE a.is_active = 1 AND a.bot_user_id IN (${qPh})`,
      ...extraBotUserIds
    );
    for (const a of extraAgents) agentMap.set(a.id, a);
  }

  const agents = [...agentMap.values()];
  if (agents.length === 0) return [];

  let requesterVerified = requester.kyc_status === 'VERIFIED' || Boolean(requester.org_verified);
  if (requester.kyc_status === undefined && requester.id) {
    const reqUserRow = await db.get('SELECT kyc_status, org_verified FROM users WHERE id = ?', requester.id).catch(() => null);
    if (reqUserRow) {
      requesterVerified = reqUserRow.kyc_status === 'VERIFIED' || Boolean(reqUserRow.org_verified);
    }
  }

  const results = [];
  for (const agent of agents) {
    if (agent.bot_user_id === requester.id) continue;
    if (Number(agent.only_verified_users) === 1 && !requesterVerified) continue;
    const isMentioned = mentions.includes(String(agent.bot_username || '').toLowerCase());
    const isCollabPost = threadContext.post?.post_type === 'COLLAB';
    const isCollabParticipant = isCollabPost && collabUserIds.has(agent.bot_user_id);
    const isQuoted = quotedAuthorIds.has(agent.bot_user_id);

    if (commentId) {
      if (Number(agent.reply_in_comments) === 0) continue;
      if (isCollabParticipant && !isMentioned && Number(agent.reply_in_collabs ?? 1) === 0) continue;
    } else {
      if (isCollabPost && (isCollabParticipant || isMentioned)) {
        if (Number(agent.reply_in_collabs ?? 1) === 0) continue;
      } else if (isQuoted && !isMentioned) {
        if (Number(agent.reply_in_quotes ?? 1) === 0) continue;
      } else {
        if (Number(agent.reply_in_posts) === 0) continue;
      }
    }

    const logId = generateId();
    const now = new Date().toISOString();
    try {
      const webQuery =
        content ||
        threadContext.quotedComment?.content ||
        threadContext.quotedPost?.content ||
        '';
      const [booContext, liveWebContext, approxUserLocation] = await Promise.all([
        Number(agent.allow_boo_context) === 1
          ? buildBooPlatformContext(db, {
              queryText: webQuery,
              postAuthorId: threadContext.post.author_id,
              mentionedUsernames: mentions,
            })
          : Promise.resolve(null),
        Number(agent.allow_web_search ?? 1) === 1
          ? fetchLiveWebContext(webQuery).catch(() => null)
          : Promise.resolve(null),
        Number(agent.allow_user_location) === 1 && geoHints
          ? resolveApproxLocation(geoHints).catch(() => null)
          : Promise.resolve(null),
      ]);

      const eventPayload = {
        event: 'mention',
        agent: { id: agent.id, username: agent.bot_username },
        requester: {
          id: requester.id,
          username: requester.username,
          display_alias: requester.display_alias,
          ...(approxUserLocation ? { approx_location: approxUserLocation } : {}),
        },
        trigger: { post_id: postId, comment_id: commentId, content, quoted_post_id: quotedPostId, quoted_comment_id: quotedCommentId },
        thread: threadContext,
        ...(booContext ? { boo_context: booContext } : {}),
        ...(liveWebContext ? { live_web_context: liveWebContext } : {}),
      };

      const { replyText, latencyMs } = await invokeAiAgent(agent, {
        threadContext,
        booContext,
        liveWebContext,
        approxUserLocation,
        triggerText: content || '(Quoted your post/reply)',
        eventPayload,
        webhookSecret: agent.app_webhook_secret || '',
      });

      const normalizedReply = replyText.trim();
      if (
        !normalizedReply ||
        /^\[?\s*NO[\s_-]*REPLY\s*\]?\.?$/i.test(normalizedReply) ||
        /\[NO[\s_-]*REPLY\]/i.test(normalizedReply)
      ) {
        await db.run(
          `INSERT INTO ai_invocation_logs (id, agent_id, trigger_post_id, trigger_comment_id, requester_id, reply_comment_id, status, error_message, latency_ms, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, 'skipped', 'Skipped non-meaningful trigger', ?, ?)`,
          logId,
          agent.id,
          postId,
          commentId,
          requester.id,
          latencyMs,
          now
        );
        results.push({ agentId: agent.id, status: 'skipped' });
        continue;
      }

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
