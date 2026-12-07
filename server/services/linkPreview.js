import dns from 'node:dns/promises';
import net from 'node:net';

const CACHE_MAX = 500;
const HIT_TTL_MS = 30 * 60 * 1000;
const MISS_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 2200;
const MAX_HTML_BYTES = 262144; // 256 KB
const MAX_REDIRECTS = 3;

const previewCache = new Map();

function setCache(key, value, ttlMs) {
  if (previewCache.has(key)) previewCache.delete(key);
  previewCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (previewCache.size > CACHE_MAX) {
    const oldest = previewCache.keys().next().value;
    if (oldest !== undefined) previewCache.delete(oldest);
  }
}

function getCache(key) {
  const entry = previewCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    previewCache.delete(key);
    return undefined;
  }
  // Refresh LRU position
  previewCache.delete(key);
  previewCache.set(key, entry);
  return entry.value;
}

function isPrivateIp(ip) {
  if (!ip) return true;
  const cleaned = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (cleaned.startsWith('::ffff:')) {
    return isPrivateIp(cleaned.slice(7));
  }
  const version = net.isIP(cleaned);
  if (version === 4) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // ULA
    if (cleaned.startsWith('fe80') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) return true; // link-local
    if (cleaned.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function validatePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const hostname = (parsed.hostname || '').toLowerCase();
  if (!hostname) return null;
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.arpa')
  ) {
    return null;
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) return null;
    return parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) return null;
    for (const rec of records) {
      if (isPrivateIp(rec.address)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaTags(html) {
  const metas = new Map();
  const metaRegex = /<meta\s+([^>]*?)>/gi;
  let m;
  while ((m = metaRegex.exec(html)) !== null) {
    const attrsStr = m[1];
    const attrs = {};
    const attrRegex = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    let a;
    while ((a = attrRegex.exec(attrsStr)) !== null) {
      const k = a[1].toLowerCase();
      const v = a[2] ?? a[3] ?? a[4] ?? '';
      attrs[k] = v;
    }
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase().trim();
    const content = attrs.content ? decodeHtmlEntities(attrs.content) : '';
    if (key && content && !metas.has(key)) {
      metas.set(key, content);
    }
  }
  return metas;
}

function extractTitleTag(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeHtmlEntities(m[1]) : '';
}

function resolveImageUrl(rawImage, baseUrl) {
  if (!rawImage) return null;
  try {
    const resolved = new URL(rawImage, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export function extractExternalUrl(text) {
  if (!text || typeof text !== 'string') return null;
  const matches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/gi);
  if (!matches) return null;
  for (let raw of matches) {
    // Strip common trailing punctuation
    raw = raw.replace(/[),.!?;:'"]+$/, '');
    try {
      const u = new URL(raw);
      // Skip internal Boo community/group invite paths which have dedicated cards
      if (/^\/(c|g)\/[a-zA-Z0-9_-]+/i.test(u.pathname)) continue;
      return u.toString();
    } catch {
      continue;
    }
  }
  return null;
}

async function fetchHtmlWithRedirects(startUrl) {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await validatePublicUrl(currentUrl);
    if (!safeUrl) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; BooLinkPreview/1.0; +https://boo.app)',
          'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return null;
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      if (!res.ok) return null;

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        return null;
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const text = await res.text();
        return { html: text.slice(0, MAX_HTML_BYTES), finalUrl: safeUrl.toString() };
      }

      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.byteLength;
        if (total >= MAX_HTML_BYTES) {
          try { await reader.cancel(); } catch {}
          break;
        }
      }
      const html = Buffer.concat(chunks).toString('utf8');
      return { html, finalUrl: safeUrl.toString() };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function fetchExternalLinkPreview(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let normalized;
  try {
    normalized = new URL(rawUrl).toString();
  } catch {
    return null;
  }

  const cached = getCache(normalized);
  if (cached !== undefined) return cached;

  const fetched = await fetchHtmlWithRedirects(normalized);
  if (!fetched) {
    setCache(normalized, null, MISS_TTL_MS);
    return null;
  }

  const { html, finalUrl } = fetched;
  const metas = extractMetaTags(html);

  const title = (
    metas.get('og:title') ||
    metas.get('twitter:title') ||
    extractTitleTag(html) ||
    ''
  ).slice(0, 180);

  const description = (
    metas.get('og:description') ||
    metas.get('twitter:description') ||
    metas.get('description') ||
    ''
  ).slice(0, 280);

  const rawImage =
    metas.get('og:image:secure_url') ||
    metas.get('og:image') ||
    metas.get('twitter:image') ||
    metas.get('twitter:image:src') ||
    '';

  const image = resolveImageUrl(rawImage, finalUrl);
  const domain = new URL(finalUrl).hostname.replace(/^www\./i, '');

  if (!title && !description && !image) {
    setCache(normalized, null, MISS_TTL_MS);
    return null;
  }

  const preview = {
    kind: 'link',
    url: finalUrl,
    domain,
    title: title || domain,
    description: description || null,
    image: image || null,
  };

  setCache(normalized, preview, HIT_TTL_MS);
  return preview;
}

export async function extractExternalLinkPreview(text) {
  const url = extractExternalUrl(text);
  if (!url) return null;
  return fetchExternalLinkPreview(url);
}

function stripTagsToText(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Extracts a clean, readable single-page document (title, site, headings, paragraphs, bullets)
 * for Boo's in-app browser Reader / One-Page PDF view with full SSRF protection.
 */
export async function fetchReaderArticle(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const cacheKey = `reader:${rawUrl.trim()}`;
  const cached = getCache(cacheKey);
  if (cached !== undefined) return cached;

  const validated = await validatePublicUrl(rawUrl.trim());
  if (!validated) return null;

  const fetched = await fetchHtmlSafely(validated.toString());
  if (!fetched || !fetched.html) {
    setCache(cacheKey, null, MISS_TTL_MS);
    return null;
  }

  const { html, finalUrl } = fetched;
  const metas = extractMetaTags(html);
  const title = (
    metas.get('og:title') ||
    metas.get('twitter:title') ||
    extractTitleTag(html) ||
    new URL(finalUrl).hostname.replace(/^www\./i, '')
  ).slice(0, 220);
  const siteName = (metas.get('og:site_name') || new URL(finalUrl).hostname.replace(/^www\./i, '')).slice(0, 80);
  const description = (metas.get('og:description') || metas.get('description') || '').slice(0, 320);
  const author = (metas.get('author') || metas.get('article:author') || '').slice(0, 100) || null;
  const publishedTime = (metas.get('article:published_time') || '').slice(0, 60) || null;
  const domain = new URL(finalUrl).hostname.replace(/^www\./i, '');

  // Isolate main/article body if present, then strip script/style/nav/header/footer/aside/svg
  let scope = html;
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) || html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (articleMatch && articleMatch[1] && articleMatch[1].length > 200) {
    scope = articleMatch[1];
  } else {
    const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch && bodyMatch[1]) scope = bodyMatch[1];
  }

  const cleaned = scope
    .replace(/<(script|style|noscript|svg|iframe|nav|footer|aside|form|button)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const blocks = [];
  const blockRx = /<(h1|h2|h3|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  const seen = new Set();
  while ((m = blockRx.exec(cleaned)) !== null && blocks.length < 90) {
    const tag = m[1].toLowerCase();
    const text = stripTagsToText(m[2]);
    if (!text || text.length < (tag.startsWith('h') ? 3 : 20)) continue;
    const dedupeKey = `${tag}:${text.slice(0, 80)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    blocks.push({
      type: tag === 'h3' ? 'h2' : tag,
      text: text.slice(0, 1200),
    });
  }

  if (blocks.length === 0 && description) {
    blocks.push({ type: 'p', text: description });
  }

  const result = {
    url: finalUrl,
    domain,
    siteName,
    title,
    description: description || null,
    author,
    publishedTime,
    blocks,
  };
  setCache(cacheKey, result, HIT_TTL_MS);
  return result;
}

