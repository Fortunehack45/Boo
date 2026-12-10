import {
  diffIdSetsFallback,
  planCacheEvictionFallback,
  searchDocumentsFallback,
  serializeCsvFallback,
} from './fallback';
import type { CacheEntryMeta, CacheEvictionPlan, EngineCapabilities, IdSetDiff, SearchMatch } from './types';
import { adminWasmWorker } from './workerClient';

class AdminBooEngine {
  private initPromise: Promise<EngineCapabilities> | null = null;
  private capabilities: EngineCapabilities = {
    initialized: false,
    wasmAvailable: false,
    activeBackend: 'js-fallback',
    engineVersion: '0.1.0',
    target: 'js-fallback',
  };

  async initialize(): Promise<EngineCapabilities> {
    if (this.capabilities.initialized) return this.capabilities;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        if (adminWasmWorker.isSupported()) {
          try {
            const info = await adminWasmWorker.warmup();
            this.capabilities = {
              initialized: true,
              wasmAvailable: true,
              activeBackend: 'web-wasm',
              engineVersion: info.version,
              target: info.target,
            };
            return this.capabilities;
          } catch (err) {
            this.capabilities = {
              initialized: true,
              wasmAvailable: false,
              activeBackend: 'js-fallback',
              engineVersion: '0.1.0',
              target: 'js-fallback',
              initError: err instanceof Error ? err.message : String(err),
            };
            return this.capabilities;
          }
        }
        this.capabilities.initialized = true;
        return this.capabilities;
      })();
    }
    return this.initPromise;
  }

  getCapabilities(): EngineCapabilities {
    return this.capabilities;
  }

  async searchDocuments(query: string, documents: string[], limit = 0): Promise<SearchMatch[]> {
    if (documents.length < 2500) {
      return searchDocumentsFallback(query, documents, limit);
    }
    try {
      const caps = await this.initialize();
      if (caps.wasmAvailable) {
        return await adminWasmWorker.call<SearchMatch[]>('searchDocuments', {
          query,
          docsJson: JSON.stringify(documents),
          limit,
        });
      }
    } catch {
      // Automatic fallback
    }
    return searchDocumentsFallback(query, documents, limit);
  }

  async planCacheEviction(
    entries: CacheEntryMeta[],
    maxTotalBytes: number,
    maxEntries: number,
    nowMs = Date.now()
  ): Promise<CacheEvictionPlan> {
    if (entries.length < 500) {
      return planCacheEvictionFallback(entries, maxTotalBytes, maxEntries, nowMs);
    }
    const payloadJson = JSON.stringify({
      entries,
      max_total_bytes: maxTotalBytes,
      max_entries: maxEntries,
      now_ms: nowMs,
    });
    try {
      const caps = await this.initialize();
      if (caps.wasmAvailable) {
        return await adminWasmWorker.call<CacheEvictionPlan>('planCacheEviction', { payloadJson });
      }
    } catch {
      // Automatic fallback
    }
    return planCacheEvictionFallback(entries, maxTotalBytes, maxEntries, nowMs);
  }

  async diffIdSets(prev: string[], next: string[]): Promise<IdSetDiff> {
    if (prev.length + next.length < 2000) {
      return diffIdSetsFallback(prev, next);
    }
    const payloadJson = JSON.stringify({ prev, next });
    try {
      const caps = await this.initialize();
      if (caps.wasmAvailable) {
        return await adminWasmWorker.call<IdSetDiff>('diffIdSets', { payloadJson });
      }
    } catch {
      // Automatic fallback
    }
    return diffIdSetsFallback(prev, next);
  }

  async serializeCsv(headers: string[], rows: string[][]): Promise<string> {
    if (rows.length < 1500) {
      return serializeCsvFallback(headers, rows);
    }
    const payloadJson = JSON.stringify({ headers, rows });
    try {
      const caps = await this.initialize();
      if (caps.wasmAvailable) {
        return await adminWasmWorker.call<string>('serializeCsv', { payloadJson });
      }
    } catch {
      // Automatic fallback
    }
    return serializeCsvFallback(headers, rows);
  }
}

export const booEngine = new AdminBooEngine();
export type * from './types';
