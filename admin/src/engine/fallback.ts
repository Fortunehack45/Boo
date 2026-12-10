import type { CacheEntryMeta, CacheEvictionPlan, IdSetDiff, SearchMatch } from './types';

export function searchDocumentsFallback(
  query: string,
  documents: string[],
  limit = 0
): SearchMatch[] {
  const norm = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm) {
    const cap = limit === 0 ? documents.length : Math.min(limit, documents.length);
    const all: SearchMatch[] = [];
    for (let i = 0; i < cap; i++) all.push({ index: i, score: 1 });
    return all;
  }
  const terms = norm.split(' ').filter(Boolean);
  const hits: SearchMatch[] = [];
  for (let i = 0; i < documents.length; i++) {
    const doc = (documents[i] || '').toLowerCase();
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

export function planCacheEvictionFallback(
  entries: CacheEntryMeta[],
  maxTotalBytes: number,
  maxEntries: number,
  nowMs = Date.now()
): CacheEvictionPlan {
  const evictKeys: string[] = [];
  const survivors: CacheEntryMeta[] = [];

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

export function diffIdSetsFallback(prev: string[], next: string[]): IdSetDiff {
  const prevSet = new Set(prev);
  const nextSet = new Set(next);
  const added_indices: number[] = [];
  let unchanged_count = 0;
  for (let i = 0; i < next.length; i++) {
    if (prevSet.has(next[i])) unchanged_count++;
    else added_indices.push(i);
  }
  const removed_indices: number[] = [];
  for (let i = 0; i < prev.length; i++) {
    if (!nextSet.has(prev[i])) removed_indices.push(i);
  }
  return { added_indices, removed_indices, unchanged_count };
}

export function serializeCsvFallback(headers: string[], rows: string[][]): string {
  if (!headers.length) return '';
  const escapeCell = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((_, idx) => escapeCell(row[idx] ?? '')).join(','));
  }
  return lines.join('\n');
}
