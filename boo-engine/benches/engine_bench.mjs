import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import {
  analyze_pixel_forensics_json,
  analyze_portrait_face_json,
  initSync,
  plan_cache_eviction_json,
  rank_feed_json,
  resize_rgba_bilinear,
  scan_media_metadata_json,
  search_documents_json,
  serialize_csv_json,
} from '../../client/src/engine/wasm-pkg/boo_engine_web.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const wasmBytes = readFileSync(
  path.join(ROOT_DIR, 'client/src/engine/wasm-pkg/boo_engine_web_bg.wasm')
);
initSync({ module: wasmBytes });

function bench(label, iterations, warmup, fn) {
  for (let i = 0; i < warmup; i++) fn();
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const totalMs = performance.now() - t0;
  return { label, iterations, totalMs, avgMs: totalMs / iterations };
}

// Baseline pure-JS implementations matching pre-Rust mediaAuthenticity.ts & fallback.ts
function scanMediaJs(bytes, kind, filename) {
  const headCap = kind === 1 ? 204_800 : 163_840;
  const tailCap = kind === 1 ? 65_536 : 32_768;
  const toLatin1 = (arr) => {
    let out = '';
    for (let i = 0; i < arr.length; i += 0x8000) {
      out += String.fromCharCode(...arr.subarray(i, Math.min(i + 0x8000, arr.length)));
    }
    return out;
  };
  const head = toLatin1(bytes.subarray(0, Math.min(bytes.length, headCap)));
  const tail = bytes.length > headCap ? toLatin1(bytes.subarray(Math.max(0, bytes.length - tailCap))) : '';
  const combined = tail ? `${head}\n${tail}` : head;
  const ai = /synthid/i.test(combined) ? 'SynthID Watermark' : /midjourney/i.test(filename) ? 'Midjourney' : null;
  const exif = /Exif\0\0|iPhone|Samsung/i.test(kind === 1 ? combined : head);
  return { ai_tag: ai, has_camera_exif: exif };
}

function analyzePixelForensicsJs(rgba, w, h, natW, natH, hasExif) {
  const total = w * h;
  const gray = new Float32Array(total);
  let hiSat = 0;
  for (let i = 0; i < total; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (mx > 90 && (mx - mn) / mx > 0.62) hiSat++;
  }
  let lapSum = 0;
  let lapSq = 0;
  let smooth = 0;
  let cnt = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap = Math.abs(4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]);
      lapSum += lap;
      lapSq += lap * lap;
      if (lap < 1.2) smooth++;
      cnt++;
    }
  }
  const mean = lapSum / cnt;
  const variance = lapSq / cnt - mean * mean;
  let score = natW === 1024 && natH === 1024 && !hasExif ? 48 : 0;
  if (!hasExif && smooth / cnt > 0.42 && variance < 140) score += 24;
  if (hiSat / total > 0.38 && !hasExif) score += 20;
  return score;
}

function analyzePortraitFaceJs(rgba, w, h) {
  const luma = new Float32Array(w * h);
  let sum = 0;
  let sq = 0;
  let skinCount = 0;
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = rgba[i * 4];
      const g = rgba[i * 4 + 1];
      const b = rgba[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      luma[i] = lum;
      sum += lum;
      sq += lum * lum;
      const yv = lum;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (yv >= 28 && yv <= 245 && cb >= 74 && cb <= 132 && cr >= 129 && cr <= 182) {
        skinCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { sum, sq, skinCount, minX, maxX, minY, maxY, len: luma.length };
}

function resizeRgbaJs(rgba, srcW, srcH, dstW, dstH) {
  const out = new Uint8Array(dstW * dstH * 4);
  const xs = (srcW - 1) / (dstW - 1);
  const ys = (srcH - 1) / (dstH - 1);
  for (let dy = 0; dy < dstH; dy++) {
    const syf = dy * ys;
    const y0 = Math.floor(syf);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = syf - y0;
    const wyInv = 1 - wy;
    for (let dx = 0; dx < dstW; dx++) {
      const sxf = dx * xs;
      const x0 = Math.floor(sxf);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = sxf - x0;
      const wxInv = 1 - wx;
      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const o = (dy * dstW + dx) * 4;
      for (let c = 0; c < 4; c++) {
        out[o + c] = Math.round(
          (rgba[i00 + c] * wxInv + rgba[i10 + c] * wx) * wyInv +
            (rgba[i01 + c] * wxInv + rgba[i11 + c] * wx) * wy
        );
      }
    }
  }
  return out;
}

function rankFeedJs(items) {
  return [...items]
    .map((it, idx) => ({ idx, score: it.views_count + it.likes_count * 3, ts: it.created_at_ms }))
    .sort((a, b) => b.score - a.score || b.ts - a.ts || a.idx - b.idx)
    .map((x) => x.idx);
}

function searchDocsJs(query, docs) {
  const norm = query.trim().toLowerCase();
  const terms = norm.split(' ');
  const hits = [];
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i].toLowerCase();
    let score = d.startsWith(norm) ? 120 : d.includes(norm) ? 60 : 0;
    let ok = true;
    for (const t of terms) {
      const pos = d.indexOf(t);
      if (pos === -1) {
        ok = false;
        break;
      }
      score += pos === 0 ? 40 : 10;
    }
    if (ok) hits.push({ index: i, score });
  }
  hits.sort((a, b) => b.score - a.score || a.index - b.index);
  return hits;
}

function serializeCsvJs(headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [headers.map(esc).join(','), ...rows.map((r) => headers.map((_, i) => esc(r[i] ?? '')).join(','))].join('\n');
}

// Synthetic realistic fixtures
const mediaBuf = new Uint8Array(270_336);
mediaBuf.fill(65);
const tagBytes = new TextEncoder().encode('Google Veo encoder SynthID');
mediaBuf.set(tagBytes, 250_000);

const rgba192 = new Uint8Array(192 * 192 * 4);
for (let i = 0; i < 192 * 192; i++) {
  rgba192[i * 4] = (i * 13) & 255;
  rgba192[i * 4 + 1] = (i * 29) & 255;
  rgba192[i * 4 + 2] = (i * 47) & 255;
  rgba192[i * 4 + 3] = 255;
}

const rgba160 = new Uint8Array(160 * 160 * 4);
rgba160.set(rgba192.subarray(0, 160 * 160 * 4));

const rgba1080 = new Uint8Array(1080 * 1080 * 4);
for (let i = 0; i < 1080 * 1080 * 4; i += 4) {
  rgba1080[i] = 200;
  rgba1080[i + 1] = 140;
  rgba1080[i + 2] = 110;
  rgba1080[i + 3] = 255;
}

function makeFeed(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `post_${i}`,
    created_at_ms: 1_700_000_000_000 + i * 1000,
    views_count: (i * 37) % 10000,
    likes_count: (i * 11) % 500,
    reposts_count: i % 20,
    comments_count: i % 35,
    author_verified: i % 4 === 0,
    subscribers_only: false,
  }));
}

function makeDocs(n) {
  return Array.from({ length: n }, (_, i) =>
    i % 7 === 0
      ? `Lagos Nigeria tech community creator #${i} building @boo_app`
      : `Post ${i} sharing daily updates from Abuja and Port Harcourt`
  );
}

const results = [];
function compare(op, iters, warm, jsFn, wasmFn) {
  const jsRes = bench(`${op} [JS]`, iters, warm, jsFn);
  const wasmRes = bench(`${op} [WASM]`, iters, warm, wasmFn);
  const speedup = jsRes.avgMs / wasmRes.avgMs;
  results.push({
    op,
    jsMs: jsRes.avgMs.toFixed(3),
    wasmMs: wasmRes.avgMs.toFixed(3),
    ratio: `${speedup.toFixed(2)}x ${speedup >= 1 ? 'WASM faster' : 'JS faster'}`,
  });
}

compare('scanMediaMetadata (270KB)', 40, 5,
  () => scanMediaJs(mediaBuf, 1, 'video.mp4'),
  () => JSON.parse(scan_media_metadata_json(mediaBuf, 1, 'video.mp4'))
);

compare('analyzePixelForensics (192x192)', 40, 5,
  () => analyzePixelForensicsJs(rgba192, 192, 192, 1024, 1024, false),
  () => JSON.parse(analyze_pixel_forensics_json(rgba192, 192, 192, 1024, 1024, false))
);

compare('analyzePortraitFace (160x160)', 40, 5,
  () => analyzePortraitFaceJs(rgba160, 160, 160),
  () => JSON.parse(analyze_portrait_face_json(rgba160, 160, 160))
);

compare('resizeRgba (1080->320)', 15, 3,
  () => resizeRgbaJs(rgba1080, 1080, 1080, 320, 320),
  () => resize_rgba_bilinear(rgba1080, 1080, 1080, 320, 320)
);

for (const n of [50, 500, 2000]) {
  const feed = makeFeed(n);
  const payload = JSON.stringify({ items: feed, options: { mode: 'trending', limit: 50 } });
  compare(`rankFeed (n=${n})`, n >= 1000 ? 15 : 40, 3,
    () => rankFeedJs(feed),
    () => JSON.parse(rank_feed_json(payload))
  );
}

for (const n of [100, 500, 2000]) {
  const docs = makeDocs(n);
  const docsJson = JSON.stringify(docs);
  compare(`searchDocuments (n=${n})`, n >= 1000 ? 15 : 40, 3,
    () => searchDocsJs('lagos nigeria', docs),
    () => JSON.parse(search_documents_json('lagos nigeria', docsJson, 50))
  );
}

const csvHeaders = ['id', 'username', 'email', 'bio', 'created_at'];
const csvRows2000 = Array.from({ length: 2000 }, (_, i) => [
  `u_${i}`,
  `user_${i}`,
  `user_${i}@boo.ng`,
  `Hello "Boo" community from Lagos #${i}, writing safe CSV`,
  '2026-12-10T00:00:00Z',
]);
const csvPayload2000 = JSON.stringify({ headers: csvHeaders, rows: csvRows2000 });
compare('serializeCsv (2000 rows)', 15, 2,
  () => serializeCsvJs(csvHeaders, csvRows2000),
  () => JSON.parse(serialize_csv_json(csvPayload2000))
);

const cacheEntries200 = Array.from({ length: 200 }, (_, i) => ({
  key: `boo_cache:v1:k_${i}`,
  timestamp_ms: 1_700_000_000_000 + i * 100,
  byte_size: 4096,
  ttl_ms: 600_000,
}));
const cachePayload200 = JSON.stringify({
  entries: cacheEntries200,
  max_total_bytes: 500_000,
  max_entries: 120,
  now_ms: 1_700_000_050_000,
});
compare('planCacheEviction (200 entries)', 40, 5,
  () =>
    cacheEntries200
      .slice()
      .sort((a, b) => a.timestamp_ms - b.timestamp_ms)
      .slice(0, 80)
      .map((e) => e.key),
  () => JSON.parse(plan_cache_eviction_json(cachePayload200))
);

console.table(results);
