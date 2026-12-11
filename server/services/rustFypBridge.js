import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Rust FYP Acceleration Bridge (with Automatic JS Fallback)
 * ---------------------------------------------------------
 * Loads the compiled Rust `boo-fyp-node` WebAssembly module in-process in Node.js.
 * Preserves 100% compatibility: if BOO_RUST_FYP_ENABLED=false or the Rust module
 * is unavailable/errors, callers fall back seamlessly to JS ranking.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

let rustModule = null;
let loadAttempted = false;
let loadError = null;

const metrics = {
  invocations: 0,
  rustSuccesses: 0,
  fallbacks: 0,
  lastError: null,
  totalRustMs: 0,
};

export function isRustFypEnabled() {
  const flag = String(process.env.BOO_RUST_FYP_ENABLED ?? 'true').trim().toLowerCase();
  return flag !== 'false' && flag !== '0' && flag !== 'off';
}

function getRustModule() {
  if (!isRustFypEnabled()) return null;
  if (rustModule) return rustModule;
  if (loadAttempted) return null;
  loadAttempted = true;
  try {
    const wasmEntry = path.resolve(__dirname, '../native/fyp-wasm/boo_fyp_node.js');
    const mod = require(wasmEntry);
    if (typeof mod?.rankFypCandidates === 'function') {
      rustModule = mod;
      loadError = null;
      return rustModule;
    }
    loadError = 'rankFypCandidates export missing from boo_fyp_node.js';
  } catch (err) {
    loadError = err?.message || String(err);
  }
  return null;
}

/**
 * Attempts to rank pre-hydrated FYP candidates using Rust.
 * Returns null if disabled, unavailable, or on any error so caller uses JS fallback.
 */
export function tryRankFypWithRust(candidates, context = {}) {
  metrics.invocations += 1;
  const mod = getRustModule();
  if (!mod) {
    metrics.fallbacks += 1;
    return null;
  }
  const t0 = performance.now();
  try {
    const normalizedCandidates = Array.isArray(candidates)
      ? candidates.map((c) => ({
          ...c,
          age_hours: Number(c?.age_hours) || 0,
          likes_count: Number(c?.likes_count) || 0,
          comments_count: Number(c?.comments_count) || 0,
          reposts_count: Number(c?.reposts_count) || 0,
          views_count: Number(c?.views_count) || 0,
          interest_hits: Number(c?.interest_hits) || 0,
          topic_affinity: Number(c?.topic_affinity) || 0,
          ...(c?.impressions !== undefined ? { impressions: Number(c.impressions) || 0 } : {}),
          ...(c?.quality_score !== undefined ? { quality_score: Number(c.quality_score) || 0 } : {}),
        }))
      : candidates;
    const payload = JSON.stringify({ candidates: normalizedCandidates, context });
    const outJson = mod.rankFypCandidates(payload);
    const ranked = JSON.parse(outJson);
    if (!Array.isArray(ranked)) {
      throw new Error('Rust rankFypCandidates returned non-array output');
    }
    metrics.rustSuccesses += 1;
    metrics.totalRustMs += performance.now() - t0;
    return ranked;
  } catch (err) {
    metrics.fallbacks += 1;
    metrics.lastError = err?.message || String(err);
    return null;
  }
}

export function getRustFypStatus() {
  const mod = getRustModule();
  return {
    enabled: isRustFypEnabled(),
    rustAvailable: Boolean(mod),
    loadError,
    invocations: metrics.invocations,
    rustSuccesses: metrics.rustSuccesses,
    fallbacks: metrics.fallbacks,
    avgRustMs:
      metrics.rustSuccesses > 0
        ? Number((metrics.totalRustMs / metrics.rustSuccesses).toFixed(3))
        : 0,
    lastError: metrics.lastError,
  };
}
