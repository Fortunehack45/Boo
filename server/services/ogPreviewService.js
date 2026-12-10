import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { cacheService } from './cacheService.js';
import { escapeScriptJson, validateOutboundUrl } from '../utils/urlSecurity.js';

const OG_IMAGE_CACHE_TTL_SEC = 86_400; // 24 hours for versioned/extracted previews
const MAX_VIDEO_POSTER_QUEUE = 50;
const MAX_CONCURRENT_FFMPEG = 2;

let activeFfmpegJobs = 0;
const videoPosterQueue = [];
const inFlightVideoJobs = new Map();

// ---------------------------------------------------------------------------
// 1. Zero-Dependency Raster PNG Encoder (for crawler-compatible fallbacks & play overlay)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodeRgbaPng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(rgba, width, height, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= width || y >= height || a <= 0) return;
  const idx = (y * width + x) * 4;
  const alpha = a / 255;
  const inv = 1 - alpha;
  rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
  rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * inv));
}

function drawPlayButtonOverlay(rgba, width, height, radius = 48) {
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const outerR = radius;
  const innerR = radius - 3;

  // Translucent dark circular backdrop + crisp white ring
  for (let dy = -outerR - 2; dy <= outerR + 2; dy++) {
    for (let dx = -outerR - 2; dx <= outerR + 2; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist <= innerR) {
        blendPixel(rgba, width, height, cx + dx, cy + dy, 14, 17, 22, 148);
      } else if (dist <= outerR) {
        blendPixel(rgba, width, height, cx + dx, cy + dy, 255, 255, 255, 220);
      } else if (dist <= outerR + 1.2) {
        const aa = Math.max(0, 1 - (dist - outerR) / 1.2);
        blendPixel(rgba, width, height, cx + dx, cy + dy, 255, 255, 255, Math.round(180 * aa));
      }
    }
  }

  // Centered white play triangle (slightly offset right for optical balance)
  const triSize = Math.round(radius * 0.44);
  const xLeft = cx - Math.round(triSize * 0.36);
  const xRight = cx + Math.round(triSize * 0.72);
  const spanX = Math.max(1, xRight - xLeft);
  for (let px = xLeft; px <= xRight; px++) {
    const t = (px - xLeft) / spanX;
    const halfH = Math.round(triSize * 0.86 * (1 - t));
    for (let py = cy - halfH; py <= cy + halfH; py++) {
      blendPixel(rgba, width, height, px, py, 255, 255, 255, 245);
    }
  }
}

let cachedPlayOverlayPng = null;
export function getPlayOverlayPng() {
  if (cachedPlayOverlayPng) return cachedPlayOverlayPng;
  const size = 140;
  const rgba = Buffer.alloc(size * size * 4, 0);
  drawPlayButtonOverlay(rgba, size, size, 58);
  cachedPlayOverlayPng = encodeRgbaPng(size, size, rgba);
  return cachedPlayOverlayPng;
}

// 5x7 crisp bitmap font for Boo monogram fallbacks
const GLYPHS_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['10010', '10010', '10010', '11111', '00010', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

const fallbackPngCache = new Map();

export function generateBrandedFallbackPng({
  width = 400,
  height = 400,
  initials = 'B',
  mode = 'monogram', // 'monogram' | 'video' | 'locked'
} = {}) {
  const cleanInit = String(initials || 'B')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 2) || 'B';
  const key = `${width}x${height}:${mode}:${cleanInit}`;
  const existing = fallbackPngCache.get(key);
  if (existing) return existing;

  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ty = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const tx = x / Math.max(1, width - 1);
      const idx = (y * width + x) * 4;
      if (mode === 'video' || mode === 'locked') {
        // Deep slate to dark emerald ambient gradient
        rgba[idx] = Math.round(14 + ty * 7);
        rgba[idx + 1] = Math.round(17 + ty * 19 + tx * 6);
        rgba[idx + 2] = Math.round(22 + ty * 12);
        rgba[idx + 3] = 255;
      } else {
        // Rich Boo emerald gradient
        rgba[idx] = Math.round(16 - ty * 10);
        rgba[idx + 1] = Math.round(185 - ty * 55);
        rgba[idx + 2] = Math.round(129 - ty * 36);
        rgba[idx + 3] = 255;
      }
    }
  }

  if (mode === 'video') {
    drawPlayButtonOverlay(rgba, width, height, Math.round(Math.min(width, height) * 0.14));
  } else if (mode === 'locked') {
    // Clean emerald circular lock badge in center
    const cx = Math.floor(width / 2);
    const cy = Math.floor(height / 2);
    const r = Math.round(Math.min(width, height) * 0.16);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.hypot(dx, dy) <= r) {
          blendPixel(rgba, width, height, cx + dx, cy + dy, 16, 185, 129, 44);
        }
      }
    }
    // Simple crisp padlock body + shackle
    const bw = Math.round(r * 0.72);
    const bh = Math.round(r * 0.56);
    for (let py = cy - 2; py <= cy + bh; py++) {
      for (let px = cx - Math.floor(bw / 2); px <= cx + Math.floor(bw / 2); px++) {
        blendPixel(rgba, width, height, px, py, 16, 185, 129, 255);
      }
    }
    const sr = Math.round(bw * 0.34);
    for (let dy = -sr; dy <= 0; dy++) {
      for (let dx = -sr; dx <= sr; dx++) {
        const d = Math.hypot(dx, dy);
        if (d >= sr - 4 && d <= sr) {
          blendPixel(rgba, width, height, cx + dx, cy - 2 + dy, 16, 185, 129, 255);
        }
      }
    }
  } else {
    // Crisp 5x7 monogram letters centered
    const scale = Math.max(8, Math.round(Math.min(width, height) * 0.045));
    const gap = cleanInit.length > 1 ? scale : 0;
    const totalW = cleanInit.length * 5 * scale + (cleanInit.length - 1) * gap;
    const totalH = 7 * scale;
    const startX = Math.floor((width - totalW) / 2);
    const startY = Math.floor((height - totalH) / 2);
    for (let cIdx = 0; cIdx < cleanInit.length; cIdx++) {
      const glyph = GLYPHS_5X7[cleanInit[cIdx]] || GLYPHS_5X7.B;
      const ox = startX + cIdx * (5 * scale + gap);
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] !== '1') continue;
          for (let py = 0; py < scale; py++) {
            for (let px = 0; px < scale; px++) {
              blendPixel(rgba, width, height, ox + gx * scale + px, startY + gy * scale + py, 255, 255, 255, 255);
            }
          }
        }
      }
    }
  }

  const png = encodeRgbaPng(width, height, rgba);
  if (fallbackPngCache.size > 64) {
    const first = fallbackPngCache.keys().next().value;
    if (first) fallbackPngCache.delete(first);
  }
  fallbackPngCache.set(key, png);
  return png;
}

// ---------------------------------------------------------------------------
// 2. Version Hashing & Cache Invalidation
// ---------------------------------------------------------------------------
export function computePreviewVersion(...parts) {
  const h = crypto.createHash('sha256');
  for (const p of parts) {
    h.update(String(p ?? ''));
    h.update('|');
  }
  return h.digest('hex').slice(0, 10);
}

export async function invalidatePostPreviewCache(postId) {
  if (!postId) return;
  await cacheService.delPrefix(`og:post:${postId}:`);
  await cacheService.delPrefix(`og:video-poster:${postId}:`);
}

export async function invalidateProfilePreviewCache(username) {
  if (!username) return;
  await cacheService.delPrefix(`og:profile:${String(username).toLowerCase()}:`);
}

export async function invalidateCommunityPreviewCache(communityId) {
  if (!communityId) return;
  await cacheService.delPrefix(`og:community:${communityId}:`);
}

export async function invalidateGroupPreviewCache(groupId) {
  if (!groupId) return;
  await cacheService.delPrefix(`og:group:${groupId}:`);
}

// ---------------------------------------------------------------------------
// 3. Video Cover Extraction & Translucent Play-Button Overlay (Bounded & Cached)
// ---------------------------------------------------------------------------
async function runFfmpegOverlayOnImage(imageBuf) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'boo-og-overlay-'));
  try {
    const inPath = path.join(tmpDir, 'cover.bin');
    const overlayPath = path.join(tmpDir, 'play.png');
    const outPath = path.join(tmpDir, 'out.jpg');
    await Promise.all([
      fs.writeFile(inPath, imageBuf),
      fs.writeFile(overlayPath, getPlayOverlayPng()),
    ]);
    const ok = await new Promise((resolve) => {
      execFile(
        'ffmpeg',
        [
          '-y',
          '-i',
          inPath,
          '-i',
          overlayPath,
          '-filter_complex',
          '[0:v]scale=min(960\\,iw):-2[bg];[1:v][bg]scale2ref=w=min(ih\\,iw)*0.24:h=ow[ov][base];[base][ov]overlay=(W-w)/2:(H-h)/2',
          '-frames:v',
          '1',
          '-q:v',
          '3',
          outPath,
        ],
        { timeout: 5000 },
        (err) => resolve(!err)
      );
    });
    if (!ok) return null;
    const outBuf = await fs.readFile(outPath).catch(() => null);
    return outBuf && outBuf.length > 200 ? outBuf : null;
  } catch {
    return null;
  } finally {
    fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function extractVideoCoverWithPlayOverlay({
  postId,
  version,
  videoUrl,
  posterUrl,
  isProd = false,
} = {}) {
  const cacheKey = `og:video-poster:${postId}:${version || 'v1'}`;
  const cachedB64 = await cacheService.get(cacheKey);
  if (typeof cachedB64 === 'string' && cachedB64.length > 100) {
    return { buffer: Buffer.from(cachedB64, 'base64'), contentType: 'image/jpeg' };
  }

  const inflightKey = `${postId}:${version || 'v1'}`;
  if (inFlightVideoJobs.has(inflightKey)) {
    return inFlightVideoJobs.get(inflightKey);
  }

  const jobPromise = (async () => {
    // 1. If a poster data URI exists, overlay play button via ffmpeg if available, else return raw poster
    if (posterUrl && typeof posterUrl === 'string' && posterUrl.startsWith('data:image/')) {
      const m = /^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i.exec(posterUrl.trim());
      if (m) {
        const rawBuf = Buffer.from(m[2], 'base64');
        const overlaid = await runFfmpegOverlayOnImage(rawBuf);
        if (overlaid) {
          await cacheService.set(cacheKey, overlaid.toString('base64'), OG_IMAGE_CACHE_TTL_SEC);
          return { buffer: overlaid, contentType: 'image/jpeg' };
        }
        return { buffer: rawBuf, contentType: m[1].toLowerCase() };
      }
    }

    // 2. Extract first frame from video via ffmpeg and overlay translucent play button
    if (videoUrl) {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'boo-og-vid-'));
      try {
        let inputPath = '';
        let isLocalTempFile = false;
        if (videoUrl.startsWith('data:video/')) {
          const m = /^data:video\/([a-z0-9+.-]+);base64,(.+)$/i.exec(videoUrl);
          if (m) {
            const ext = m[1].includes('webm') ? 'webm' : 'mp4';
            inputPath = path.join(tmpDir, `input.${ext}`);
            await fs.writeFile(inputPath, Buffer.from(m[2], 'base64'));
            isLocalTempFile = true;
          }
        } else if (/^https?:\/\//i.test(videoUrl)) {
          const check = await validateOutboundUrl(videoUrl, { isProd, allowLocalhostInTest: false, resolveDns: true });
          if (check.ok) inputPath = check.normalized;
        }

        if (inputPath) {
          const overlayPath = path.join(tmpDir, 'play.png');
          const outPath = path.join(tmpDir, 'poster.jpg');
          await fs.writeFile(overlayPath, getPlayOverlayPng());
          const protocolWhitelist = isLocalTempFile ? 'file,pipe' : 'file,http,https,tcp,tls';
          const runFfmpeg = (seekSec) =>
            new Promise((resolve) => {
              execFile(
                'ffmpeg',
                [
                  '-y',
                  '-protocol_whitelist',
                  protocolWhitelist,
                  ...(seekSec > 0 ? ['-ss', String(seekSec)] : []),
                  '-i',
                  inputPath,
                  '-i',
                  overlayPath,
                  '-filter_complex',
                  '[0:v]scale=min(960\\,iw):-2[bg];[1:v][bg]scale2ref=w=min(ih\\,iw)*0.24:h=ow[ov][base];[base][ov]overlay=(W-w)/2:(H-h)/2',
                  '-vframes',
                  '1',
                  '-q:v',
                  '3',
                  outPath,
                ],
                { timeout: 6500 },
                (err) => resolve(!err)
              );
            });
          let ok = await runFfmpeg(0.25);
          if (!ok) ok = await runFfmpeg(0);
          if (ok) {
            const buf = await fs.readFile(outPath).catch(() => null);
            if (buf && buf.length > 200) {
              await cacheService.set(cacheKey, buf.toString('base64'), OG_IMAGE_CACHE_TTL_SEC);
              return { buffer: buf, contentType: 'image/jpeg' };
            }
          }
        }
      } catch {
        // fall through to raster PNG fallback
      } finally {
        fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }

    return null;
  })().finally(() => {
    inFlightVideoJobs.delete(inflightKey);
  });

  inFlightVideoJobs.set(inflightKey, jobPromise);
  return jobPromise;
}

function drainVideoPosterQueue() {
  while (activeFfmpegJobs < MAX_CONCURRENT_FFMPEG && videoPosterQueue.length > 0) {
    const task = videoPosterQueue.shift();
    activeFfmpegJobs += 1;
    extractVideoCoverWithPlayOverlay(task)
      .catch(() => {})
      .finally(() => {
        activeFfmpegJobs = Math.max(0, activeFfmpegJobs - 1);
        drainVideoPosterQueue();
      });
  }
}

export function enqueueVideoPosterJob(job) {
  if (!job?.postId || !job?.videoUrl) return;
  if (videoPosterQueue.length >= MAX_VIDEO_POSTER_QUEUE) {
    videoPosterQueue.shift();
  }
  videoPosterQueue.push(job);
  setImmediate(drainVideoPosterQueue);
}

// ---------------------------------------------------------------------------
// 4. Canonical Open Graph & Twitter/X HTML Renderer
// ---------------------------------------------------------------------------
export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderOgPageHtml({
  title,
  description,
  canonicalUrl,
  imageUrl,
  imageWidth = 512,
  imageHeight = 512,
  imageAlt,
  ogType = 'website',
  twitterCard = 'summary',
  videoUrl = '',
  webUrl,
  androidIntentUrl = '',
  headingText = 'Opening on Boo…',
  buttonLabel = 'Open in Boo',
}) {
  const secureImageUrl = String(imageUrl || '').replace(/^http:\/\//i, 'https://');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta property="og:site_name" content="Boo" />
  <meta property="og:type" content="${escapeHtml(ogType)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:image" content="${escapeHtml(imageUrl)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(secureImageUrl)}" />
  <meta property="og:image:width" content="${Number(imageWidth) || 512}" />
  <meta property="og:image:height" content="${Number(imageHeight) || 512}" />
  <meta property="og:image:alt" content="${escapeHtml(imageAlt || title)}" />
  ${videoUrl ? `<meta property="og:video" content="${escapeHtml(videoUrl)}" />
  <meta property="og:video:secure_url" content="${escapeHtml(String(videoUrl).replace(/^http:\/\//i, 'https://'))}" />
  <meta property="og:video:type" content="video/mp4" />` : ''}
  <meta name="twitter:card" content="${escapeHtml(twitterCard)}" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(imageUrl)}" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; background: #0E1116; color: #F3F5F8; display: flex; min-height: 100dvh; align-items: center; justify-content: center; padding: 24px; text-align: center; }
    .box { max-width: 360px; width: 100%; }
    .brand { font-size: 26px; font-weight: 900; color: #10B981; letter-spacing: -0.04em; margin-bottom: 10px; }
    .sub { color: #A1AAB8; font-size: 14px; margin: 0 0 22px; line-height: 1.45; }
    .btn { display: inline-block; width: 100%; box-sizing: border-box; padding: 13px 20px; border-radius: 999px; background: #10B981; color: #FFFFFF; font-weight: 600; font-size: 15px; text-decoration: none; }
  </style>
</head>
<body>
  <div class="box">
    <div class="brand">BOO</div>
    <p class="sub">${escapeHtml(headingText)}</p>
    <a class="btn" href="${escapeHtml(webUrl)}">${escapeHtml(buttonLabel)}</a>
  </div>
  <script>
    (function () {
      var ua = navigator.userAgent || '';
      var isBot = /bot|crawler|spider|whatsapp|facebookexternalhit|twitterbot|telegrambot|slackbot|discordbot|linkedinbot/i.test(ua);
      if (isBot) return;
      var isAndroid = /Android/i.test(ua);
      if (isAndroid && ${androidIntentUrl ? 'true' : 'false'}) {
        window.location.replace(${escapeScriptJson(androidIntentUrl || webUrl)});
      } else {
        window.location.replace(${escapeScriptJson(webUrl)});
      }
    })();
  </script>
</body>
</html>`;
}
