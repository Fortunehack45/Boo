import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  analyze_pixel_forensics_json,
  analyze_portrait_face_json,
  dedupe_strings_json,
  diff_id_sets_json,
  engine_info_json,
  initSync,
  order_comment_tree_json,
  plan_cache_eviction_json,
  rank_feed_json,
  resize_rgba_bilinear,
  scan_media_metadata_json,
  search_documents_json,
  serialize_csv_json,
  tokenize_post_text_json,
} from '../../client/src/engine/wasm-pkg/boo_engine_web.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const wasmBytes = readFileSync(
  path.join(ROOT_DIR, 'client/src/engine/wasm-pkg/boo_engine_web_bg.wasm')
);
initSync({ module: wasmBytes });

const fixtures = JSON.parse(
  readFileSync(path.join(ROOT_DIR, 'boo-engine/fixtures/contract_fixtures.json'), 'utf8')
);

function unwrap(raw) {
  const parsed = JSON.parse(raw);
  assert.equal(parsed.ok, true, `Expected ok=true, got error: ${parsed.error}`);
  return parsed.data;
}

// Pure JS reference mirrors aligned 1:1 with client/src/engine/fallback.ts
function rankFeedJs(items, opts = {}) {
  const mode = opts.mode || 'trending';
  const dedupe = Boolean(opts.dedupe);
  const verifiedOnly = Boolean(opts.verified_only);
  const excludeSubscribersOnly = Boolean(opts.exclude_subscribers_only);
  const limit = opts.limit || 0;
  const seen = dedupe ? new Set() : null;
  const scored = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (verifiedOnly && !it.author_verified) continue;
    if (excludeSubscribersOnly && it.subscribers_only) continue;
    if (seen) {
      const canonical = it.original_post_id || it.id;
      if (seen.has(canonical)) continue;
      seen.add(canonical);
    }
    const views = it.views_count || 0;
    const likes = it.likes_count || 0;
    const reposts = it.reposts_count || 0;
    const comments = it.comments_count || 0;
    const score =
      mode === 'recent'
        ? it.created_at_ms
        : mode === 'engagement'
          ? views + likes * 3 + reposts * 4 + comments * 2
          : views + likes * 3;
    scored.push({ idx: i, score, ts: it.created_at_ms || 0 });
  }
  scored.sort((a, b) => b.score - a.score || b.ts - a.ts || a.idx - b.idx);
  if (limit > 0 && scored.length > limit) scored.length = limit;
  return scored.map((s) => s.idx);
}

function searchDocsJs(query, docs, limit = 0) {
  const norm = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm) {
    const cap = limit === 0 ? docs.length : Math.min(limit, docs.length);
    return Array.from({ length: cap }, (_, i) => ({ index: i, score: 1 }));
  }
  const terms = norm.split(' ').filter(Boolean);
  const hits = [];
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i].toLowerCase();
    let score = 0;
    if (doc === norm) score += 200;
    else if (doc.startsWith(norm)) score += 120;
    else if (doc.includes(norm)) score += 60;
    let allMatch = true;
    for (const t of terms) {
      const pos = doc.indexOf(t);
      if (pos === -1) {
        allMatch = false;
        break;
      }
      if (pos === 0) score += 40;
      else {
        const prev = doc[pos - 1];
        score += ' _-./@#:'.includes(prev) ? 25 : 10;
      }
    }
    if (allMatch) hits.push({ index: i, score });
  }
  hits.sort((a, b) => b.score - a.score || a.index - b.index);
  if (limit > 0 && hits.length > limit) hits.length = limit;
  return hits;
}

function planCacheEvictionJs(entries, maxTotalBytes, maxEntries, nowMs) {
  const evictKeys = [];
  const survivors = [];
  for (const e of entries) {
    const ttl = e.ttl_ms || 0;
    if (ttl > 0 && nowMs - e.timestamp_ms > ttl) {
      evictKeys.push(e.key);
    } else {
      survivors.push(e);
    }
  }
  survivors.sort(
    (a, b) => a.timestamp_ms - b.timestamp_ms || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );
  let totalBytes = survivors.reduce((acc, s) => acc + s.byte_size, 0);
  let start = 0;
  while (start < survivors.length) {
    const countOk = maxEntries === 0 || survivors.length - start <= maxEntries;
    const bytesOk = maxTotalBytes === 0 || totalBytes <= maxTotalBytes;
    if (countOk && bytesOk) break;
    totalBytes = Math.max(0, totalBytes - survivors[start].byte_size);
    evictKeys.push(survivors[start].key);
    start++;
  }
  return {
    evict_keys: evictKeys,
    kept_count: survivors.length - start,
    projected_bytes: totalBytes,
  };
}

function serializeCsvJs(headers, rows) {
  if (!headers.length) return '';
  const escapeCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((_, idx) => escapeCell(row[idx] ?? '')).join(','));
  }
  return lines.join('\n');
}

test('WASM engine initializes cleanly and exposes metadata', () => {
  const info = unwrap(engine_info_json());
  assert.equal(info.version, '0.1.0');
  assert.equal(info.target, 'wasm32-unknown-unknown');
});

test('Shared contract fixtures: media metadata scans match expected outputs', () => {
  const enc = new TextEncoder();
  for (const fx of fixtures.metadataScans) {
    const bytes = enc.encode(fx.asciiPayload);
    const res = unwrap(scan_media_metadata_json(bytes, fx.kind, fx.filename));
    assert.equal(res.ai_tag, fx.expectedAiTag, `Mismatch ai_tag for ${fx.name}`);
    assert.equal(res.has_camera_exif, fx.expectedHasExif, `Mismatch has_camera_exif for ${fx.name}`);
  }
});

test('Shared contract fixtures: pixel forensics, portrait CV, and bilinear resize', () => {
  // Blank uniform 32x32 RGBA image must fail portrait check identically
  const uniform = new Uint8Array(32 * 32 * 4);
  for (let i = 0; i < 32 * 32; i++) {
    uniform[i * 4] = 245;
    uniform[i * 4 + 1] = 245;
    uniform[i * 4 + 2] = 245;
    uniform[i * 4 + 3] = 255;
  }
  const faceBlank = unwrap(analyze_portrait_face_json(uniform, 32, 32));
  assert.equal(faceBlank.face_detected, false);

  // Synthetic diffusion-sized smooth image without EXIF scores >= 70
  const pixSmooth = unwrap(analyze_pixel_forensics_json(uniform, 32, 32, 1024, 1024, false));
  assert.ok(pixSmooth.ai_score >= 70);
  assert.ok(pixSmooth.signals.length >= 2);

  // Bilinear resize output length exact check & solid color preservation
  const resized = resize_rgba_bilinear(uniform, 32, 32, 16, 16);
  assert.equal(resized.length, 16 * 16 * 4);
  assert.equal(resized[0], 245);
  assert.equal(resized[3], 255);
});

test('Shared contract fixtures: feed ranking parity between WASM and JS fallback', () => {
  const fx = fixtures.feedRanking;
  const wasmIdx = unwrap(rank_feed_json(JSON.stringify({ items: fx.items, options: fx.options })));
  const jsIdx = rankFeedJs(fx.items, fx.options);
  assert.deepEqual(wasmIdx, fx.expectedIndices);
  assert.deepEqual(jsIdx, wasmIdx);
});

test('Shared contract fixtures: comment tree ordering, search, tokenization, cache eviction, set diff, CSV', () => {
  // Comment tree DFS
  const nodes = [
    { id: 'c1', parent_comment_id: null },
    { id: 'c2', parent_comment_id: null },
    { id: 'r1', parent_comment_id: 'c1' },
    { id: 'r1_1', parent_comment_id: 'r1' },
  ];
  const tree = unwrap(order_comment_tree_json(JSON.stringify(nodes)));
  assert.deepEqual(
    tree.map((n) => [n.index, n.depth]),
    [
      [0, 0],
      [2, 1],
      [3, 2],
      [1, 0],
    ]
  );

  // Search parity
  const sFx = fixtures.search;
  const wasmSearch = unwrap(search_documents_json(sFx.query, JSON.stringify(sFx.documents), sFx.limit));
  const jsSearch = searchDocsJs(sFx.query, sFx.documents, sFx.limit);
  assert.deepEqual(
    wasmSearch.map((m) => m.index),
    sFx.expectedIndices
  );
  assert.deepEqual(jsSearch, wasmSearch);

  // Tokenizer
  const tFx = fixtures.tokenize;
  const tokens = unwrap(tokenize_post_text_json(tFx.text));
  assert.deepEqual(
    tokens.map((t) => t.kind),
    tFx.expectedKinds
  );

  // Cache eviction parity
  const cFx = fixtures.cacheEviction;
  const wasmCache = unwrap(
    plan_cache_eviction_json(
      JSON.stringify({
        entries: cFx.entries,
        max_total_bytes: cFx.maxTotalBytes,
        max_entries: cFx.maxEntries,
        now_ms: cFx.nowMs,
      })
    )
  );
  const jsCache = planCacheEvictionJs(cFx.entries, cFx.maxTotalBytes, cFx.maxEntries, cFx.nowMs);
  assert.deepEqual(wasmCache.evict_keys, cFx.expectedEvictKeys);
  assert.deepEqual(jsCache, wasmCache);

  // Set diff & dedupe
  const dFx = fixtures.diffSets;
  const diff = unwrap(diff_id_sets_json(JSON.stringify({ prev: dFx.prev, next: dFx.next })));
  assert.deepEqual(diff.added_indices, dFx.expectedAdded);
  assert.deepEqual(diff.removed_indices, dFx.expectedRemoved);
  assert.equal(diff.unchanged_count, dFx.expectedUnchanged);

  const dedupedSensitive = unwrap(
    dedupe_strings_json(JSON.stringify({ items: ['boo', 'BOO', 'lagos', 'boo'], case_insensitive: false }))
  );
  assert.deepEqual(dedupedSensitive, [0, 1, 2]);

  const dedupedInsensitive = unwrap(
    dedupe_strings_json(JSON.stringify({ items: ['boo', 'BOO', 'lagos', 'boo'], case_insensitive: true }))
  );
  assert.deepEqual(dedupedInsensitive, [0, 2]);

  // CSV parity with embedded quotes & commas
  const csvFx = fixtures.csv;
  const wasmCsv = unwrap(serialize_csv_json(JSON.stringify({ headers: csvFx.headers, rows: csvFx.rows })));
  const jsCsv = serializeCsvJs(csvFx.headers, csvFx.rows);
  assert.equal(wasmCsv, csvFx.expected);
  assert.equal(jsCsv, wasmCsv);
});

test('Edge cases & malformed input handling never crash or panic across WASM FFI', () => {
  // Invalid JSON returns structured { ok: false, error } without throwing/panicking
  const badRank = JSON.parse(rank_feed_json('{not valid json'));
  assert.equal(badRank.ok, false);
  assert.equal(typeof badRank.error, 'string');

  const badCsv = JSON.parse(serialize_csv_json('{bad'));
  assert.equal(badCsv.ok, false);

  // Empty inputs return clean empty outputs
  assert.deepEqual(unwrap(rank_feed_json(JSON.stringify({ items: [], options: {} }))), []);
  assert.deepEqual(unwrap(search_documents_json('', JSON.stringify(['a', 'b']), 0)), [
    { index: 0, score: 1 },
    { index: 1, score: 1 },
  ]);
  assert.deepEqual(unwrap(tokenize_post_text_json('')), []);
  assert.equal(unwrap(serialize_csv_json(JSON.stringify({ headers: [], rows: [] }))), '');

  // Mismatched RGBA dimensions reject cleanly via structured error
  const badPixel = JSON.parse(analyze_pixel_forensics_json(new Uint8Array(4), 100, 100, 100, 100, false));
  assert.equal(badPixel.ok, false);
});
