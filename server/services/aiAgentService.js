import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId } from '../utils/crypto.js';
import { isSafeMediaMime, validateOutboundUrl } from '../utils/urlSecurity.js';

const ENC_ALGO = 'aes-256-gcm';
const MAX_AI_ATTACHMENTS = 4;
const MAX_AI_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_AI_VIDEO_BYTES = 8 * 1024 * 1024;
const WEBSITE_CACHE_TTL_MS = 15 * 60_000;
const WEBSITE_CACHE_MAX = 150;
const websiteSummaryCache = new Map();

function parseMediaItemsSafe(rawItems, fallbackUrl = '') {
  const out = [];
  if (rawItems && typeof rawItems === 'string') {
    try {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.url === 'string' && item.url.trim()) {
            out.push({
              type: item.type === 'video' || String(item.url).startsWith('data:video/') ? 'video' : 'image',
              url: item.url.trim(),
              ...(typeof item.poster === 'string' && item.poster.trim() ? { poster: item.poster.trim() } : {}),
            });
          }
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (out.length === 0 && fallbackUrl && typeof fallbackUrl === 'string' && fallbackUrl.trim()) {
    const clean = fallbackUrl.trim();
    if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('data:image/') || clean.startsWith('data:video/')) {
      out.push({
        type: clean.startsWith('data:video/') ? 'video' : 'image',
        url: clean,
      });
    }
  }
  return out;
}

function summarizeMediaList(items) {
  const list = Array.isArray(items) ? items : [];
  const photo_count = list.filter((m) => m.type === 'image').length;
  const video_count = list.filter((m) => m.type === 'video').length;
  const parts = [];
  if (photo_count > 0) parts.push(`${photo_count} photo${photo_count > 1 ? 's' : ''}`);
  if (video_count > 0) parts.push(`${video_count} video${video_count > 1 ? 's' : ''}`);
  return {
    media_count: list.length,
    photo_count,
    video_count,
    media_summary: parts.join(', '),
  };
}

function extractUrlsFromText(text) {
  const raw = String(text || '');
  const matches = raw.match(/https?:\/\/[^\s<>()"']+/gi) || [];
  return Array.from(
    new Set(
      matches
        .map((u) => u.replace(/[.,!?;:)\]]+$/, '').trim())
        .filter(Boolean)
    )
  );
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

async function fetchWebsiteSummarySafe(rawUrl, { isProd = false } = {}) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  const normalizedInput = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const urlCheck = await validateOutboundUrl(normalizedInput, {
    isProd,
    allowLocalhostInTest: !isProd,
    resolveDns: true,
  });
  if (!urlCheck.ok) return null;

  const targetUrl = urlCheck.normalized;
  const cached = websiteSummaryCache.get(targetUrl);
  if (cached && Date.now() - cached.ts < WEBSITE_CACHE_TTL_MS) {
    return cached.value;
  }

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'error',
      headers: {
        'User-Agent': 'BooSocialAI/1.0 (+https://boo.ng)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      },
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('text/plain') && !contentType.includes('application/xhtml')) {
      return null;
    }
    const rawText = (await res.text()).slice(0, 131072);
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawText);
    const metaDescMatch =
      /<meta[^>]+(?:name=["']description["']|property=["']og:description["'])[^>]*content=["']([^"']+)["'][^>]*>/i.exec(rawText) ||
      /<meta[^>]+content=["']([^"']+)["'][^>]*(?:name=["']description["']|property=["']og:description["'])[^>]*>/i.exec(rawText);
    const stripped = rawText
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const value = {
      url: targetUrl,
      title: decodeHtmlEntities(titleMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      description: decodeHtmlEntities(metaDescMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 260),
      excerpt: decodeHtmlEntities(stripped).slice(0, 600),
    };
    if (websiteSummaryCache.size >= WEBSITE_CACHE_MAX) {
      const oldest = websiteSummaryCache.keys().next().value;
      if (oldest) websiteSummaryCache.delete(oldest);
    }
    websiteSummaryCache.set(targetUrl, { ts: Date.now(), value });
    return value;
  } catch {
    return null;
  }
}

async function resolveImageData(urlOrData, { isProd = false, maxBytes = MAX_AI_IMAGE_BYTES } = {}) {
  const val = String(urlOrData || '').trim();
  if (!val) return null;
  if (val.startsWith('data:image/')) {
    const m = /^data:(image\/[a-z0-9+.-]+);base64,([a-z0-9+/=\s]+)$/i.exec(val);
    if (!m) return null;
    const mimeType = m[1].toLowerCase();
    if (!isSafeMediaMime(mimeType)) return null;
    const base64 = m[2].replace(/\s+/g, '');
    const estBytes = Math.floor((base64.length * 3) / 4);
    if (estBytes === 0 || estBytes > maxBytes) return null;
    return { mimeType, base64, byteSize: estBytes };
  }
  if (/^https?:\/\//i.test(val)) {
    const check = await validateOutboundUrl(val, {
      isProd,
      allowLocalhostInTest: !isProd,
      resolveDns: true,
    });
    if (!check.ok) return null;
    try {
      const res = await fetch(check.normalized, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      const contentType = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!isSafeMediaMime(contentType) || !contentType.startsWith('image/')) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > maxBytes) return null;
      return {
        mimeType: contentType,
        base64: Buffer.from(arr).toString('base64'),
        byteSize: arr.byteLength,
      };
    } catch {
      return null;
    }
  }
  return null;
}

async function resolveVideoData(urlOrData, { isProd = false, maxBytes = MAX_AI_VIDEO_BYTES } = {}) {
  const val = String(urlOrData || '').trim();
  if (!val) return null;
  if (val.startsWith('data:video/')) {
    const m = /^data:(video\/[a-z0-9+.-]+);base64,([a-z0-9+/=\s]+)$/i.exec(val);
    if (!m) return null;
    const mimeType = m[1].toLowerCase();
    if (!isSafeMediaMime(mimeType)) return null;
    const base64 = m[2].replace(/\s+/g, '');
    const estBytes = Math.floor((base64.length * 3) / 4);
    if (estBytes === 0 || estBytes > maxBytes) return null;
    return { mimeType, base64, byteSize: estBytes };
  }
  if (/^https?:\/\//i.test(val)) {
    const check = await validateOutboundUrl(val, {
      isProd,
      allowLocalhostInTest: !isProd,
      resolveDns: true,
    });
    if (!check.ok) return null;
    try {
      const res = await fetch(check.normalized, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      const contentType = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!isSafeMediaMime(contentType) || !contentType.startsWith('video/')) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > maxBytes) return null;
      return {
        mimeType: contentType,
        base64: Buffer.from(arr).toString('base64'),
        byteSize: arr.byteLength,
      };
    } catch {
      return null;
    }
  }
  return null;
}

async function extractVideoKeyframesViaFfmpeg(videoUrl, { isProd = false } = {}) {
  if (!videoUrl || typeof videoUrl !== 'string') return [];
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'boo-ai-vid-')).catch(() => null);
  if (!tmpDir) return [];
  try {
    let inputPath = '';
    let isLocalFile = false;
    if (videoUrl.startsWith('data:video/')) {
      const m = /^data:(video\/[a-z0-9+.-]+);base64,(.+)$/i.exec(videoUrl);
      if (!m || !isSafeMediaMime(m[1])) return [];
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length === 0 || buf.length > 16 * 1024 * 1024) return [];
      const ext = m[1].includes('webm') ? 'webm' : 'mp4';
      inputPath = path.join(tmpDir, `in.${ext}`);
      await fs.writeFile(inputPath, buf);
      isLocalFile = true;
    } else if (/^https?:\/\//i.test(videoUrl)) {
      const check = await validateOutboundUrl(videoUrl, {
        isProd,
        allowLocalhostInTest: !isProd,
        resolveDns: true,
      });
      if (!check.ok) return [];
      inputPath = check.normalized;
    } else {
      return [];
    }

    const protocolWhitelist = isLocalFile ? 'file,pipe' : 'file,http,https,tcp,tls';
    const outPattern = path.join(tmpDir, 'frame-%02d.jpg');
    const ok = await new Promise((resolve) => {
      execFile(
        'ffmpeg',
        [
          '-y',
          '-protocol_whitelist',
          protocolWhitelist,
          '-i',
          inputPath,
          '-vf',
          "fps=1,scale='min(768,iw)':-2",
          '-vframes',
          '3',
          '-q:v',
          '4',
          outPattern,
        ],
        { timeout: 5000 },
        (err) => resolve(!err)
      );
    });
    if (!ok) return [];
    const frames = [];
    for (let i = 1; i <= 3; i += 1) {
      const p = path.join(tmpDir, `frame-0${i}.jpg`);
      const buf = await fs.readFile(p).catch(() => null);
      if (buf && buf.length > 100 && buf.length <= MAX_AI_IMAGE_BYTES) {
        frames.push({ mimeType: 'image/jpeg', base64: buf.toString('base64'), byteSize: buf.length });
      }
    }
    return frames;
  } catch {
    return [];
  } finally {
    fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function extractMediaAttachmentsForAi(
  threadContext,
  { provider = 'openai', isProd = false, rawDossierPosts = [] } = {}
) {
  const attachments = [];
  const mediaInventory = [];
  const candidates = [];

  const chain = Array.isArray(threadContext?.commentChain) ? threadContext.commentChain : [];
  if (chain.length > 0) {
    const triggerComment = chain[chain.length - 1];
    for (const item of parseMediaItemsSafe(triggerComment.media_items, '')) {
      candidates.push({ item, source: `trigger comment by @${triggerComment.author_username}` });
    }
  }

  const p = threadContext?.post;
  if (p && !p.subscribers_only && Number(p.is_deleted) !== 1) {
    for (const item of parseMediaItemsSafe(p.media_items, p.media_url)) {
      candidates.push({ item, source: `target post by @${p.author_username}` });
    }
  }

  const op = threadContext?.originalPost;
  if (op && !op.subscribers_only && Number(op.is_deleted) !== 1) {
    for (const item of parseMediaItemsSafe(op.media_items, op.media_url)) {
      candidates.push({ item, source: `reposted original post by @${op.author_username}` });
    }
  }

  const qp = threadContext?.quotedPost;
  if (qp && !qp.subscribers_only && Number(qp.is_deleted) !== 1) {
    for (const item of parseMediaItemsSafe(qp.media_items, qp.media_url)) {
      candidates.push({ item, source: `quoted post by @${qp.author_username}` });
    }
  }

  const qc = threadContext?.quotedComment;
  if (qc) {
    for (const item of parseMediaItemsSafe(qc.media_items, '')) {
      candidates.push({ item, source: `quoted comment by @${qc.author_username}` });
    }
  }

  const qcp = threadContext?.quotedCommentPost;
  if (qcp && !qcp.subscribers_only && Number(qcp.is_deleted) !== 1) {
    for (const item of parseMediaItemsSafe(qcp.media_items, qcp.media_url)) {
      candidates.push({ item, source: `original post on quoted reply by @${qcp.author_username}` });
    }
  }

  for (let i = Math.max(0, chain.length - 4); i < chain.length - 1; i += 1) {
    const cm = chain[i];
    for (const item of parseMediaItemsSafe(cm.media_items, '')) {
      candidates.push({ item, source: `comment by @${cm.author_username}` });
    }
  }

  if (candidates.length === 0 && Array.isArray(rawDossierPosts) && rawDossierPosts.length > 0) {
    for (const dp of rawDossierPosts.slice(0, 4)) {
      const items = parseMediaItemsSafe(dp.media_items, dp.media_url);
      if (items.length > 0) {
        candidates.push({ item: items[0], source: `recent post by @${dp.username || dp.author_username}` });
        break;
      }
    }
  }

  for (const { item, source } of candidates) {
    if (attachments.length >= MAX_AI_ATTACHMENTS) {
      mediaInventory.push({ type: item.type, source, hasVisual: false });
      continue;
    }
    if (item.type === 'image') {
      const resolved = await resolveImageData(item.url, { isProd });
      if (resolved) {
        attachments.push({
          kind: 'image',
          mimeType: resolved.mimeType,
          base64: resolved.base64,
          label: `Photo from ${source}`,
          source,
        });
        mediaInventory.push({ type: 'image', mimeType: resolved.mimeType, source, hasVisual: true });
      } else {
        mediaInventory.push({ type: 'image', source, hasVisual: false });
      }
    } else if (item.type === 'video') {
      let attached = false;
      if (provider === 'gemini') {
        const videoData = await resolveVideoData(item.url, { isProd });
        if (videoData) {
          attachments.push({
            kind: 'video',
            mimeType: videoData.mimeType,
            base64: videoData.base64,
            label: `Video from ${source}`,
            source,
          });
          mediaInventory.push({ type: 'video', mimeType: videoData.mimeType, source, hasVisual: true });
          attached = true;
        }
      }
      if (!attached) {
        const keyframes = await extractVideoKeyframesViaFfmpeg(item.url, { isProd });
        if (keyframes.length > 0) {
          for (const kf of keyframes) {
            if (attachments.length >= MAX_AI_ATTACHMENTS) break;
            attachments.push({
              kind: 'image',
              mimeType: kf.mimeType,
              base64: kf.base64,
              label: `Video frame from ${source}`,
              source,
            });
          }
          mediaInventory.push({ type: 'video', mimeType: 'image/jpeg', source, hasVisual: true });
          attached = true;
        }
      }
      if (!attached && item.poster) {
        const posterData = await resolveImageData(item.poster, { isProd });
        if (posterData) {
          attachments.push({
            kind: 'image',
            mimeType: posterData.mimeType,
            base64: posterData.base64,
            label: `Video cover frame from ${source}`,
            source,
          });
          mediaInventory.push({ type: 'video', mimeType: posterData.mimeType, source, hasVisual: true });
          attached = true;
        }
      }
      if (!attached) {
        mediaInventory.push({ type: 'video', source, hasVisual: false });
      }
    }
  }

  return { attachments, mediaInventory };
}

function buildWebhookMediaPayload(mediaAttachments, mediaInventory) {
  const out = [];
  let attachedVisualCount = 0;
  for (const att of mediaAttachments || []) {
    if (attachedVisualCount >= 2) break;
    const estBytes = att?.base64 ? Math.floor((att.base64.length * 3) / 4) : 0;
    const includeDataUri = estBytes > 0 && estBytes <= 512 * 1024;
    if (includeDataUri) attachedVisualCount += 1;
    out.push({
      type: att.kind || 'image',
      mimeType: att.mimeType,
      source: att.source,
      label: att.label,
      ...(includeDataUri ? { dataUri: `data:${att.mimeType};base64,${att.base64}` } : {}),
    });
  }
  for (const inv of mediaInventory || []) {
    if (!inv.hasVisual) {
      out.push({ type: inv.type, source: inv.source, hasVisual: false });
    }
  }
  return out;
}

function stripLargeBlobs(row, includeMedia = false) {
  if (!row || typeof row !== 'object') return row;
  const copy = { ...row };
  if (!includeMedia) {
    if ('media_url' in copy) copy.media_url = '';
    if ('media_items' in copy) copy.media_items = '[]';
    delete copy.media_items_summary;
    return copy;
  }
  if (typeof copy.media_url === 'string' && copy.media_url.startsWith('data:')) {
    copy.media_url = '[inline-media]';
  }
  if (typeof copy.media_items === 'string' && copy.media_items.length > 2048) {
    const summary = summarizeMediaList(parseMediaItemsSafe(copy.media_items, ''));
    copy.media_items_summary = summary;
    copy.media_items = '[]';
  }
  return copy;
}

function sanitizeThreadContextForWebhook(threadContext, { includeMedia = false } = {}) {
  if (!threadContext || typeof threadContext !== 'object') return threadContext;
  return {
    ...threadContext,
    post: stripLargeBlobs(threadContext.post, includeMedia),
    originalPost: stripLargeBlobs(threadContext.originalPost, includeMedia),
    quotedPost: stripLargeBlobs(threadContext.quotedPost, includeMedia),
    quotedComment: stripLargeBlobs(threadContext.quotedComment, includeMedia),
    quotedCommentPost: stripLargeBlobs(threadContext.quotedCommentPost, includeMedia),
    allComments: Array.isArray(threadContext.allComments)
      ? threadContext.allComments.map((c) => stripLargeBlobs(c, includeMedia))
      : [],
    commentChain: Array.isArray(threadContext.commentChain)
      ? threadContext.commentChain.map((c) => stripLargeBlobs(c, includeMedia))
      : [],
  };
}

async function assertSafeAgentEndpoint(rawUrl) {
  const isProd =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.VERCEL && process.env.VERCEL_ENV !== 'development');
  const check = await validateOutboundUrl(rawUrl, {
    isProd,
    allowLocalhostInTest: !isProd,
    resolveDns: true,
  });
  if (!check.ok) {
    throw new Error(`Blocked unsafe AI endpoint: ${check.error}`);
  }
  return check.normalized;
}

function deriveEncryptionKey(secret) {
  return crypto.createHash('sha256').update(`boo-ai-key:${secret}`).digest();
}

function getEncryptionKey() {
  const secret =
    process.env.BOO_AI_ENCRYPTION_KEY ||
    process.env.BOO_TOKEN_SECRET ||
    process.env.AEGIS_TOKEN_SECRET ||
    'dev-only-insecure-token-secret-change-in-prod';
  return deriveEncryptionKey(secret);
}

function getDecryptionKeys() {
  const secrets = [
    process.env.BOO_AI_ENCRYPTION_KEY,
    process.env.BOO_AI_ENCRYPTION_KEY_PREVIOUS,
    process.env.BOO_TOKEN_SECRET,
    process.env.BOO_TOKEN_SECRET_PREVIOUS,
    process.env.AEGIS_TOKEN_SECRET,
    process.env.AEGIS_TOKEN_SECRET_PREVIOUS,
    'dev-only-insecure-token-secret-change-in-prod',
  ].filter(Boolean);
  return [...new Set(secrets)].map(deriveEncryptionKey);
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
  if (parts.length !== 3) {
    throw new Error(
      'Unable to decrypt this AI agent API key. Check the server encryption-key configuration or update the API key in the Developer Portal.'
    );
  }
  const [ivHex, tagHex, dataHex] = parts;
  for (const key of getDecryptionKeys()) {
    try {
      const decipher = crypto.createDecipheriv(ENC_ALGO, key, Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
      ]);
      return decrypted.toString('utf8');
    } catch {
      // Try the remaining active and previous keys.
    }
  }
  throw new Error(
    'Unable to decrypt this AI agent API key. The encryption key may have changed; restore the key used when it was saved as BOO_AI_ENCRYPTION_KEY_PREVIOUS, or update the API key in the Developer Portal.'
  );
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
    `SELECT p.id, p.author_id, p.content, p.post_type, p.original_post_id, p.media_url, p.media_items,
            p.location_tag, p.link_preview_json, p.views_count, p.is_ai_generated, p.paid_partnership,
            p.collab_user_id, p.collab_user_ids_json, p.subscribers_only, p.quoted_post_id, p.quoted_comment_id,
            COALESCE(p.is_deleted, 0) as is_deleted, p.created_at,
            u.username as author_username, u.display_alias as author_alias
     FROM posts p
     JOIN users u ON u.id = p.author_id
     WHERE p.id = ?`,
    postId
  );
  if (!post || Number(post.is_deleted) === 1) return null;

  let originalPost = null;
  if (post.post_type === 'REPOST' && post.original_post_id) {
    const orig = await db.get(
      `SELECT p.id, p.author_id, p.content, p.post_type, p.media_url, p.media_items, p.location_tag,
              p.subscribers_only, COALESCE(p.is_deleted, 0) as is_deleted, p.created_at,
              u.username as author_username, u.display_alias as author_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ? AND COALESCE(p.is_deleted, 0) = 0`,
      post.original_post_id
    );
    if (orig) originalPost = orig;
  }

  let poll = null;
  if (!post.subscribers_only) {
    const rawPoll = await db.get('SELECT question, options_json, ends_at FROM polls WHERE post_id = ?', postId).catch(() => null);
    if (rawPoll) {
      let opts = [];
      try {
        const parsedOpts = JSON.parse(rawPoll.options_json || '[]');
        if (Array.isArray(parsedOpts)) opts = parsedOpts;
      } catch {
        opts = [];
      }
      poll = { question: rawPoll.question, options: opts, ends_at: rawPoll.ends_at };
    }
  }

  let quotedPost = null;
  let quotedPostComments = [];
  if (post.quoted_post_id) {
    quotedPost = await db.get(
      `SELECT p.id, p.author_id, p.content, p.media_url, p.media_items, p.location_tag,
              p.subscribers_only, COALESCE(p.is_deleted, 0) as is_deleted,
              u.username as author_username, u.display_alias as author_alias
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ?`,
      post.quoted_post_id
    );
    if (quotedPost && !quotedPost.subscribers_only && Number(quotedPost.is_deleted) !== 1) {
      quotedPostComments = await db.all(
        `SELECT c.id, c.parent_comment_id, c.content, c.media_items, c.created_at,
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
      `SELECT c.id, c.post_id, c.author_id, c.content, c.media_items, c.created_at,
              u.username as author_username, u.display_alias as author_alias
       FROM post_comments c
       JOIN users u ON u.id = c.author_id
       WHERE c.id = ?`,
      post.quoted_comment_id
    );
    if (quotedComment) {
      quotedCommentPost = await db.get(
        `SELECT p.id, p.author_id, p.content, p.media_url, p.media_items, p.location_tag,
                p.subscribers_only, COALESCE(p.is_deleted, 0) as is_deleted,
                u.username as author_username, u.display_alias as author_alias
         FROM posts p
         JOIN users u ON u.id = p.author_id
         WHERE p.id = ?`,
        quotedComment.post_id
      );
    }
  }

  const allComments = !post.subscribers_only
    ? await db.all(
        `SELECT c.id, c.parent_comment_id, c.author_id, c.content, c.media_items, c.created_at,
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
      `SELECT c.id, c.parent_comment_id, c.author_id, c.content, c.media_items, c.created_at,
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
    originalPost,
    poll,
    quotedPost,
    quotedPostComments,
    quotedComment,
    quotedCommentPost,
    allComments,
    commentChain,
  };
}

function mapPublicPostSummary(row, includeMedia = false) {
  const summary = includeMedia
    ? summarizeMediaList(parseMediaItemsSafe(row.media_items, row.media_url))
    : { media_count: 0, media_types: [], has_image: false, has_video: false, media_summary: '' };
  return {
    id: row.id,
    author_id: row.author_id,
    username: row.username || row.author_username || '',
    display_alias: row.display_alias || row.author_alias || '',
    content: String(row.content || '').slice(0, 320),
    location_tag: row.location_tag || '',
    likes_count: Number(row.likes_count || 0),
    comments_count: Number(row.comments_count || 0),
    views_count: Number(row.views_count || 0),
    ...summary,
    created_at: row.created_at,
  };
}

export async function buildBooPlatformContext(
  db,
  {
    queryText = '',
    postAuthorId = null,
    mentionedUsernames = [],
    botUsername = '',
    extraUserIds = [],
    allowAllPosts = false,
    allowAccountProfiles = false,
    allowBioWebsites = false,
    allowAccountMentions = false,
    allowPostMedia = false,
    isProd = false,
  } = {}
) {
  const stopWords = new Set(['the', 'and', 'for', 'are', 'but', 'not', 'you', 'this', 'that', 'with', 'what', 'when', 'where', 'who', 'why', 'how', 'from', 'have', 'has', 'about', 'can', 'will', 'just', 'like']);
  const keywords = Array.from(
    new Set(
      String(queryText || '')
        .toLowerCase()
        .replace(/@[a-z0-9_]+/g, ' ')
        .split(/[^a-z0-9_]+/)
        .filter((w) => w.length >= 3 && !stopWords.has(w))
    )
  ).slice(0, 6);

  const postSelect = `
    SELECT p.id, p.author_id, p.content, p.media_url, p.media_items, p.location_tag, p.views_count, p.created_at,
           u.username, u.display_alias,
           (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) as likes_count,
           (SELECT COUNT(*) FROM post_comments pc WHERE pc.post_id = p.id) as comments_count
    FROM posts p
    JOIN users u ON u.id = p.author_id
  `;

  const publicPostRows = [];
  if (allowAllPosts) {
    const seenIds = new Set();
    const pushPost = (row) => {
      if (!row || seenIds.has(row.id)) return;
      seenIds.add(row.id);
      publicPostRows.push(row);
    };

    for (const kw of keywords) {
      const rows = await db.all(
        `${postSelect}
         WHERE p.subscribers_only = 0 AND COALESCE(p.is_deleted, 0) = 0 AND LOWER(p.content) LIKE ?
         ORDER BY p.created_at DESC
         LIMIT 6`,
        `%${kw}%`
      );
      for (const r of rows) pushPost(r);
    }

    if (postAuthorId) {
      const authorPosts = await db.all(
        `${postSelect}
         WHERE p.author_id = ? AND p.subscribers_only = 0 AND COALESCE(p.is_deleted, 0) = 0
         ORDER BY p.created_at DESC
         LIMIT 8`,
        postAuthorId
      );
      for (const r of authorPosts) pushPost(r);
    }

    const recent = await db.all(
      `${postSelect}
       WHERE p.subscribers_only = 0 AND COALESCE(p.is_deleted, 0) = 0
       ORDER BY p.created_at DESC
       LIMIT 20`
    );
    for (const r of recent) pushPost(r);
  }

  const accountDossiers = [];
  if (allowAccountProfiles || allowBioWebsites || allowAccountMentions) {
    // Resolve up to 5 accounts for full account dossiers (profiles, bios, websites, own posts, and mentions/about)
    const dossierUserMap = new Map();
  const botLower = String(botUsername || '').trim().toLowerCase();
  const orderedUsernames = Array.from(
    new Set([
      ...mentionedUsernames.map((u) => String(u || '').trim().toLowerCase()).filter((u) => u && u !== botLower),
      ...keywords,
    ])
  ).slice(0, 8);

  const userSelectFields = `
    u.id, u.username, u.display_alias, u.bio, u.city, u.precise_location, u.interests,
    u.website_url, u.profile_links, u.kyc_status, u.is_organization, u.org_verified, u.org_name, u.created_at,
    (SELECT COUNT(*) FROM follows f1 WHERE f1.target_user_id = u.id) as followers_count,
    (SELECT COUNT(*) FROM follows f2 WHERE f2.follower_id = u.id) as following_count,
    (SELECT COUNT(*) FROM posts p0 WHERE p0.author_id = u.id AND COALESCE(p0.is_deleted, 0) = 0) as posts_count
  `;

  for (const uname of orderedUsernames) {
    if (dossierUserMap.size >= 5) break;
    const u = await db.get(
      `SELECT ${userSelectFields} FROM users u WHERE LOWER(u.username) = ?`,
      uname
    );
    if (u && !dossierUserMap.has(u.id)) dossierUserMap.set(u.id, u);
  }

  const candidateIds = Array.from(new Set([postAuthorId, ...extraUserIds].filter(Boolean)));
  for (const uid of candidateIds) {
    if (dossierUserMap.size >= 5) break;
    if (dossierUserMap.has(uid)) continue;
    const u = await db.get(
      `SELECT ${userSelectFields} FROM users u WHERE u.id = ?`,
      uid
    );
    if (u && String(u.username || '').toLowerCase() !== botLower) {
      dossierUserMap.set(u.id, u);
    }
  }

  const resolvedAccounts = Array.from(dossierUserMap.values()).slice(0, 5);
  let remainingWebsiteFetches = 3;

  for (const u of resolvedAccounts) {
    let affRow = null;
    let ownPostRows = [];
    let ownPosts = [];
    if (allowAccountProfiles) {
      affRow = await db.get(
        `SELECT o.display_alias, o.org_name, o.username
         FROM organization_affiliations oa
         JOIN users o ON o.id = oa.org_user_id
         WHERE oa.affiliate_user_id = ? AND o.org_verified = 1
         LIMIT 1`,
        u.id
      ).catch(() => null);

      ownPostRows = await db.all(
        `${postSelect}
         WHERE (p.author_id = ? OR p.collab_user_id = ?)
           AND p.subscribers_only = 0
           AND COALESCE(p.is_deleted, 0) = 0
         ORDER BY p.created_at DESC
         LIMIT 10`,
        u.id,
        u.id
      );
      ownPosts = ownPostRows.map((r) => mapPublicPostSummary(r, allowPostMedia));
    }

    let parsedLinks = [];
    const websiteSummaries = [];
    if (allowBioWebsites) {
      try {
        const pl = JSON.parse(u.profile_links || '[]');
        if (Array.isArray(pl)) parsedLinks = pl;
      } catch {
        parsedLinks = [];
      }

      const candidateUrls = Array.from(
        new Set([
          ...(u.website_url ? [String(u.website_url).trim()] : []),
          ...parsedLinks.map((l) => (typeof l === 'string' ? l : l?.url || '')).filter(Boolean),
          ...extractUrlsFromText(u.bio || ''),
        ])
      ).slice(0, 2);

      for (const siteUrl of candidateUrls) {
        if (remainingWebsiteFetches <= 0) break;
        remainingWebsiteFetches -= 1;
        const snap = await fetchWebsiteSummarySafe(siteUrl, { isProd }).catch(() => null);
        if (snap) websiteSummaries.push(snap);
      }
    }

    let mentionsAndAbout = [];
    if (allowAccountMentions) {
      const aliasNeedle = String(u.display_alias || '').trim().toLowerCase();
      const hasAliasSearch = aliasNeedle.length >= 4 && aliasNeedle !== u.username.toLowerCase();
      const mentionPosts = await db.all(
        `SELECT DISTINCT p.id, p.content, p.media_url, p.media_items, p.location_tag, p.created_at,
                au.username as author_username, au.display_alias as author_alias
         FROM posts p
         JOIN users au ON au.id = p.author_id
         WHERE p.author_id != ?
           AND p.subscribers_only = 0
           AND COALESCE(p.is_deleted, 0) = 0
           AND (
             LOWER(p.content) LIKE ?
             ${hasAliasSearch ? 'OR LOWER(p.content) LIKE ?' : ''}
             OR EXISTS (SELECT 1 FROM post_tags pt WHERE pt.post_id = p.id AND pt.tagged_user_id = ?)
           )
         ORDER BY p.created_at DESC
         LIMIT 10`,
        ...(hasAliasSearch
          ? [u.id, `%@${u.username.toLowerCase()}%`, `%${aliasNeedle}%`, u.id]
          : [u.id, `%@${u.username.toLowerCase()}%`, u.id])
      );

      const mentionComments = await db.all(
        `SELECT c.id, c.post_id, c.content, c.media_items, c.created_at,
                cu.username as author_username, cu.display_alias as author_alias
         FROM post_comments c
         JOIN posts p ON p.id = c.post_id
         JOIN users cu ON cu.id = c.author_id
         WHERE c.author_id != ?
           AND p.subscribers_only = 0
           AND COALESCE(p.is_deleted, 0) = 0
           AND LOWER(c.content) LIKE ?
         ORDER BY c.created_at DESC
         LIMIT 10`,
        u.id,
        `%@${u.username.toLowerCase()}%`
      );

      const emptyMedia = { media_count: 0, media_types: [], has_image: false, has_video: false, media_summary: '' };
      mentionsAndAbout = [
        ...mentionPosts.map((mp) => ({
          kind: 'post',
          id: mp.id,
          author_username: mp.author_username,
          author_alias: mp.author_alias,
          content: String(mp.content || '').slice(0, 260),
          location_tag: mp.location_tag || '',
          ...(allowPostMedia ? summarizeMediaList(parseMediaItemsSafe(mp.media_items, mp.media_url)) : emptyMedia),
          created_at: mp.created_at,
        })),
        ...mentionComments.map((mc) => ({
          kind: 'comment',
          id: mc.id,
          post_id: mc.post_id,
          author_username: mc.author_username,
          author_alias: mc.author_alias,
          content: String(mc.content || '').slice(0, 260),
          ...(allowPostMedia ? summarizeMediaList(parseMediaItemsSafe(mc.media_items, '')) : emptyMedia),
          created_at: mc.created_at,
        })),
      ].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }

    accountDossiers.push({
      id: u.id,
      username: u.username,
      display_alias: u.display_alias,
      profileIncluded: allowAccountProfiles,
      ...(allowAccountProfiles
        ? {
            bio: u.bio || '',
            city: u.city || '',
            kyc_status: u.kyc_status,
            is_organization: Boolean(u.is_organization),
            org_verified: Boolean(u.org_verified),
            org_name: u.org_name || '',
            affiliated_org: affRow
              ? { display_alias: affRow.org_name || affRow.display_alias, username: affRow.username }
              : null,
            followers_count: Number(u.followers_count || 0),
            following_count: Number(u.following_count || 0),
            posts_count: Number(u.posts_count || 0),
            ownPosts,
            ownPostRawRows: ownPostRows,
          }
        : {}),
      ...(allowBioWebsites
        ? {
            website_url: u.website_url || '',
            profile_links: parsedLinks,
            websiteSummaries,
          }
        : {}),
      ...(allowAccountMentions
        ? {
            mentionsAndAbout,
          }
        : {}),
    });
  }
  }

  let trendingHashtags = [];
  let postCountRow = null;
  let userCountRow = null;
  if (allowAllPosts) {
    [trendingHashtags, postCountRow, userCountRow] = await Promise.all([
      db.all(
        `SELECT tag, COUNT(*) as count
         FROM post_hashtags
         GROUP BY tag
         ORDER BY count DESC
         LIMIT 8`
      ).catch(() => []),
      db.get('SELECT COUNT(*) as c FROM posts WHERE subscribers_only = 0 AND COALESCE(is_deleted, 0) = 0').catch(() => ({ c: 0 })),
      db.get("SELECT COUNT(*) as c FROM users WHERE role != 'admin'").catch(() => ({ c: 0 })),
    ]);
  }

  // Strip raw media blobs helper before storing on booContext
  const cleanDossiers = accountDossiers.map(({ ownPostRawRows: _omit, ...rest }) => rest);

  const result = {
    ...(allowAllPosts
      ? {
          platformStats: {
            totalPublicPosts: Number(postCountRow?.c || 0),
            totalUsers: Number(userCountRow?.c || 0),
          },
          recentPublicPosts: publicPostRows.slice(0, 30).map((r) => mapPublicPostSummary(r, allowPostMedia)),
          trendingHashtags,
        }
      : {
          platformStats: null,
          recentPublicPosts: [],
          trendingHashtags: [],
        }),
    accountDossiers: cleanDossiers,
    mentionedProfiles: cleanDossiers,
  };
  Object.defineProperty(result, '_rawDossierPosts', {
    value: allowAccountProfiles && allowPostMedia ? accountDossiers.flatMap((d) => d.ownPostRawRows || []) : [],
    enumerable: false,
    configurable: true,
  });
  return result;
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

function formatPromptMessages({
  agent,
  threadContext,
  booContext,
  liveWebContext,
  approxUserLocation = null,
  mediaInventory = [],
  triggerText,
}) {
  const allowPostMedia = Number(agent?.allow_post_media) === 1;
  const lines = [];
  lines.push(`Current UTC Date/Time: ${new Date().toISOString()}`);
  lines.push(`Your Boo account: @${agent.bot_username}`);
  if (threadContext?.post) {
    const p = threadContext.post;
    lines.push('');
    lines.push(`=== TARGET POST YOU ARE REPLYING TO (Post ID: ${p.id}, by ${p.author_alias} @${p.author_username}) ===`);
    lines.push(p.subscribers_only ? '[Subscriber-only post]' : (p.content || '[Media post]'));
    if (!p.subscribers_only) {
      if (p.location_tag) lines.push(`Post Location Tag: ${p.location_tag}`);
      if (allowPostMedia) {
        const pMedia = summarizeMediaList(parseMediaItemsSafe(p.media_items, p.media_url));
        if (pMedia.media_summary) lines.push(`Attached Media on Target Post: ${pMedia.media_summary}`);
      }
      if (threadContext.poll?.question) {
        const opts = (threadContext.poll.options || []).map((o) => o.label).join(' | ');
        lines.push(`Poll: ${threadContext.poll.question} [Options: ${opts}]`);
      }
      if (p.link_preview_json) {
        try {
          const lp = JSON.parse(p.link_preview_json);
          if (lp?.title || lp?.url) {
            lines.push(`Embedded Link Preview: ${lp.title || ''} (${lp.url || ''})`);
          }
        } catch {
          // ignore malformed preview
        }
      }
    }
  }
  if (threadContext?.originalPost) {
    const op = threadContext.originalPost;
    lines.push('');
    lines.push(`=== REPOSTED ORIGINAL POST (by ${op.author_alias} @${op.author_username}) ===`);
    lines.push(op.subscribers_only ? '[Subscriber-only post]' : (op.content || '[Media post]'));
    if (!op.subscribers_only && allowPostMedia) {
      const opMedia = summarizeMediaList(parseMediaItemsSafe(op.media_items, op.media_url));
      if (opMedia.media_summary) lines.push(`Attached Media on Original Post: ${opMedia.media_summary}`);
    }
  }
  if (threadContext?.quotedPost) {
    const q = threadContext.quotedPost;
    lines.push('');
    lines.push(`=== QUOTED POST (the user above quoted this post by ${q.author_alias} @${q.author_username}) ===`);
    lines.push(q.subscribers_only || q.is_deleted ? (q.is_deleted ? '[Deleted post]' : '[Subscriber-only post]') : (q.content || '[Media post]'));
    if (!q.subscribers_only && !q.is_deleted && allowPostMedia) {
      const qMedia = summarizeMediaList(parseMediaItemsSafe(q.media_items, q.media_url));
      if (qMedia.media_summary) lines.push(`Attached Media on Quoted Post: ${qMedia.media_summary}`);
    }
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
    if (threadContext?.quotedCommentPost && !threadContext.quotedCommentPost.subscribers_only && !threadContext.quotedCommentPost.is_deleted) {
      const qpMedia = allowPostMedia
        ? summarizeMediaList(parseMediaItemsSafe(threadContext.quotedCommentPost.media_items, threadContext.quotedCommentPost.media_url))
        : { media_summary: '' };
      lines.push(
        `(Original post by @${threadContext.quotedCommentPost.author_username}: ${threadContext.quotedCommentPost.content || '[Media post]'}${
          qpMedia.media_summary ? ` | Media: ${qpMedia.media_summary}` : ''
        })`
      );
    }
  }
  if (allowPostMedia && mediaInventory.length > 0) {
    lines.push('');
    lines.push('=== VISUAL PICTURES & VIDEO FRAMES ATTACHED FOR YOU TO INSPECT ===');
    for (const inv of mediaInventory) {
      lines.push(`- [${inv.type.toUpperCase()}] From ${inv.source}${inv.hasVisual ? ' (visual attached inline)' : ' (metadata only)'}`);
    }
  }
  if (threadContext?.allComments?.length) {
    lines.push('');
    lines.push('=== FULL COMMENT SECTION ON TARGET POST ===');
    for (const c of threadContext.allComments) {
      const cMedia = allowPostMedia ? summarizeMediaList(parseMediaItemsSafe(c.media_items, '')) : { media_summary: '' };
      lines.push(
        `- ${c.author_alias} (@${c.author_username}): ${c.content || '[Media]'}${cMedia.media_summary ? ` [${cMedia.media_summary}]` : ''}`
      );
    }
  }
  if (threadContext?.commentChain?.length) {
    lines.push('');
    lines.push('=== DIRECT REPLY CHAIN LEADING TO THIS TRIGGER ===');
    for (const c of threadContext.commentChain) {
      const cMedia = allowPostMedia ? summarizeMediaList(parseMediaItemsSafe(c.media_items, '')) : { media_summary: '' };
      lines.push(
        `- ${c.author_alias} (@${c.author_username}): ${c.content || '[Media]'}${cMedia.media_summary ? ` [${cMedia.media_summary}]` : ''}`
      );
    }
  }
  if (booContext) {
    lines.push('');
    lines.push('=== PUBLIC BOO PLATFORM DATA (Posts, Bios, Bio Website Links & Mentions) ===');
    if (booContext.platformStats) {
      lines.push(
        `Platform Stats: ${booContext.platformStats.totalPublicPosts} public posts | ${booContext.platformStats.totalUsers} accounts`
      );
    }
    if (booContext.trendingHashtags?.length) {
      lines.push(`Trending hashtags: ${booContext.trendingHashtags.map((h) => `#${h.tag}`).join(', ')}`);
    }
    const dossiers = Array.isArray(booContext.accountDossiers) && booContext.accountDossiers.length > 0
      ? booContext.accountDossiers
      : (booContext.mentionedProfiles || []);
    if (dossiers.length > 0) {
      lines.push('');
      lines.push('=== ACCOUNT PROFILES, BIOS, BIO WEBSITES & MENTIONS ACROSS BOO ===');
      for (const prof of dossiers) {
        const showProfile = prof.profileIncluded !== false && 'bio' in prof;
        const badgeParts = [];
        if (showProfile) {
          if (prof.kyc_status === 'VERIFIED') badgeParts.push('Verified');
          if (prof.org_verified) badgeParts.push(`Org${prof.org_name ? `: ${prof.org_name}` : ''}`);
          if (prof.affiliated_org?.display_alias) badgeParts.push(`Affiliated: ${prof.affiliated_org.display_alias}`);
        }
        lines.push(
          `Account @${prof.username} (${prof.display_alias})${badgeParts.length ? ` [${badgeParts.join(' · ')}]` : ''}:`
        );
        if (showProfile) {
          lines.push(`  Bio: ${prof.bio || 'No bio'} | City: ${prof.city || 'N/A'} | Followers: ${prof.followers_count ?? 0} | Posts: ${prof.posts_count ?? 0}`);
        }
        if (prof.website_url) lines.push(`  Bio Website: ${prof.website_url}`);
        if (Array.isArray(prof.profile_links) && prof.profile_links.length > 0) {
          lines.push(`  Profile Links: ${prof.profile_links.slice(0, 5).map((l) => (typeof l === 'string' ? l : l?.url || l?.label || '')).filter(Boolean).join(', ')}`);
        }
        if (Array.isArray(prof.websiteSummaries) && prof.websiteSummaries.length > 0) {
          for (const ws of prof.websiteSummaries) {
            lines.push(
              `  Website Snapshot (${ws.url}): Title="${ws.title || 'Untitled'}"${ws.description ? ` | Desc="${ws.description}"` : ''}${ws.excerpt ? ` | Excerpt="${ws.excerpt.slice(0, 260)}"` : ''}`
            );
          }
        }
        if (Array.isArray(prof.ownPosts) && prof.ownPosts.length > 0) {
          lines.push(`  Recent posts by @${prof.username}:`);
          for (const op of prof.ownPosts.slice(0, 6)) {
            lines.push(
              `    - ${(op.content || '[Media post]').slice(0, 180)}${op.media_summary ? ` [${op.media_summary}]` : ''}${op.location_tag ? ` · ${op.location_tag}` : ''}`
            );
          }
        }
        if (Array.isArray(prof.mentionsAndAbout) && prof.mentionsAndAbout.length > 0) {
          lines.push(`  Posts & comments mentioning or about @${prof.username}:`);
          for (const mp of prof.mentionsAndAbout.slice(0, 8)) {
            lines.push(
              `    - [${mp.kind === 'comment' ? 'Comment' : 'Post'} by @${mp.author_username}]: ${(mp.content || '[Media]').slice(0, 180)}${mp.media_summary ? ` [${mp.media_summary}]` : ''}`
            );
          }
        }
      }
    }
    if (booContext.recentPublicPosts?.length) {
      lines.push('');
      lines.push('Recent Public Posts Across Boo:');
      for (const rp of booContext.recentPublicPosts.slice(0, 25)) {
        lines.push(
          `- @${rp.username}: ${(rp.content || '[Media post]').slice(0, 220)}${rp.media_summary ? ` [${rp.media_summary}]` : ''}${rp.location_tag ? ` (${rp.location_tag})` : ''}`
        );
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
  lines.push('Reply naturally and conversationally to the TARGET POST/COMMENT above (under 800 characters). If photos/videos or account profiles/websites are provided above, use them accurately. If the message is not meaningful and does not warrant a reply, respond with exactly [NO_REPLY].');

  const systemPrompt =
    agent.system_prompt?.trim() ||
    'You are a helpful AI on Boo. Reply naturally, concisely, and directly like a real person commenting under a post.';

  return { systemPrompt, userPrompt: lines.join('\n') };
}

export async function invokeAiAgent(
  agent,
  {
    threadContext,
    booContext,
    liveWebContext = null,
    approxUserLocation = null,
    mediaAttachments = [],
    mediaInventory = [],
    triggerText,
    eventPayload,
    webhookSecret = '',
  }
) {
  const start = Date.now();
  if (agent.mode === 'webhook') {
    if (!agent.webhook_url) {
      throw new Error('Webhook URL is not configured for this AI agent.');
    }
    const safeWebhookUrl = await assertSafeAgentEndpoint(agent.webhook_url);
    const body = JSON.stringify(eventPayload);
    const sig = crypto
      .createHmac('sha256', webhookSecret || agent.id)
      .update(body)
      .digest('hex');

    const res = await fetch(safeWebhookUrl, {
      method: 'POST',
      redirect: 'error',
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
    mediaInventory,
    triggerText,
  });

  if (agent.provider === 'gemini') {
    const model = !agent.model || agent.model === 'gemini-2.0-flash' ? 'gemini-3.8-flash' : agent.model;
    const base = agent.api_base_url
      ? await assertSafeAgentEndpoint(agent.api_base_url.replace(/\/+$/, ''))
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const url = base.includes('?') ? `${base}&key=${encodeURIComponent(apiKey)}` : `${base}?key=${encodeURIComponent(apiKey)}`;
    const parts = [{ text: userPrompt }];
    for (const att of mediaAttachments) {
      if (att && att.base64 && att.mimeType) {
        parts.push({ inlineData: { mimeType: att.mimeType, data: att.base64 } });
      }
    }
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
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
      ? await assertSafeAgentEndpoint(agent.api_base_url.replace(/\/+$/, ''))
      : 'https://api.anthropic.com/v1/messages';
    const CLAUDE_IMG_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
    const claudeImages = mediaAttachments
      .filter((att) => att.kind === 'image' && att.base64 && CLAUDE_IMG_MIMES.has(att.mimeType === 'image/jpg' ? 'image/jpeg' : att.mimeType))
      .map((att) => ({
        type: 'image',
        source: {
          type: 'base64',
          media_type: att.mimeType === 'image/jpg' ? 'image/jpeg' : att.mimeType,
          data: att.base64,
        },
      }));
    const userContent =
      claudeImages.length > 0
        ? [{ type: 'text', text: userPrompt }, ...claudeImages]
        : userPrompt;
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        system: systemPrompt,
        messages: [{ role: 'user', content: userContent }],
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
  let usesUserEndpoint = false;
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
    usesUserEndpoint = true;
  }
  if (agent.provider !== 'custom' && agent.api_base_url) {
    const base = agent.api_base_url.replace(/\/+$/, '');
    endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    usesUserEndpoint = true;
  }
  if (usesUserEndpoint) {
    endpoint = await assertSafeAgentEndpoint(endpoint);
  }

  const resolvedModel =
    agent.provider === 'groq' && (!agent.model || agent.model === 'llama-3.3-70b-versatile')
      ? defaultModel
      : (agent.model || defaultModel);

  const visionImages = mediaAttachments.filter((att) => att.kind === 'image' && att.base64 && att.mimeType);
  const multimodalContent =
    visionImages.length > 0
      ? [
          { type: 'text', text: userPrompt },
          ...visionImages.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: 'auto' },
          })),
        ]
      : userPrompt;

  const callOpenAiCompatible = async (contentPayload) =>
    fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: resolvedModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: contentPayload },
        ],
        max_tokens: agent.provider === 'groq' ? 1024 : 450,
        temperature: 0.7,
      }),
      signal: AbortSignal.timeout(180000),
    });

  let res = await callOpenAiCompatible(multimodalContent);
  if (!res.ok && Array.isArray(multimodalContent) && (res.status === 400 || res.status === 422)) {
    // Graceful automatic fallback for text-only custom/Groq/DeepSeek models that reject image_url arrays
    res = await callOpenAiCompatible(userPrompt);
  }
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

  const isProd =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.VERCEL && process.env.VERCEL_ENV !== 'development');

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
        threadContext.post?.content ||
        '';
      const extraUserIds = Array.from(
        new Set([requester.id, threadContext.post?.author_id, ...quotedAuthorIds, ...collabUserIds].filter(Boolean))
      );
      const allowAllPosts = Number(agent.allow_boo_context) === 1;
      const allowAccountProfiles = Number(agent.allow_account_profiles) === 1;
      const allowBioWebsites = Number(agent.allow_bio_websites) === 1;
      const allowAccountMentions = Number(agent.allow_account_mentions) === 1;
      const allowPostMedia = Number(agent.allow_post_media) === 1;

      const [booContext, liveWebContext, approxUserLocation] = await Promise.all([
        allowAllPosts || allowAccountProfiles || allowBioWebsites || allowAccountMentions
          ? buildBooPlatformContext(db, {
              queryText: webQuery,
              postAuthorId: threadContext.post.author_id,
              mentionedUsernames: mentions,
              botUsername: agent.bot_username,
              extraUserIds,
              allowAllPosts,
              allowAccountProfiles,
              allowBioWebsites,
              allowAccountMentions,
              allowPostMedia,
              isProd,
            })
          : Promise.resolve(null),
        Number(agent.allow_web_search ?? 1) === 1
          ? fetchLiveWebContext(webQuery).catch(() => null)
          : Promise.resolve(null),
        Number(agent.allow_user_location) === 1 && geoHints
          ? resolveApproxLocation(geoHints).catch(() => null)
          : Promise.resolve(null),
      ]);

      const { attachments: mediaAttachments, mediaInventory } = allowPostMedia
        ? await extractMediaAttachmentsForAi(threadContext, {
            provider: agent.provider,
            isProd,
            rawDossierPosts: booContext?._rawDossierPosts || [],
          })
        : { attachments: [], mediaInventory: [] };

      const webhookMedia = allowPostMedia ? buildWebhookMediaPayload(mediaAttachments, mediaInventory) : [];
      const safeThreadPayload = {
        ...sanitizeThreadContextForWebhook(threadContext, { includeMedia: allowPostMedia }),
        ...(webhookMedia.length > 0 ? { media: webhookMedia } : {}),
      };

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
        thread: safeThreadPayload,
        ...(booContext ? { boo_context: booContext } : {}),
        ...(liveWebContext ? { live_web_context: liveWebContext } : {}),
      };

      const { replyText, latencyMs } = await invokeAiAgent(agent, {
        threadContext,
        booContext,
        liveWebContext,
        approxUserLocation,
        mediaAttachments,
        mediaInventory,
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
