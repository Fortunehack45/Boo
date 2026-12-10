export type EngineBackend = 'web-wasm' | 'js-fallback';

export interface EngineCapabilities {
  initialized: boolean;
  wasmAvailable: boolean;
  activeBackend: EngineBackend;
  engineVersion: string;
  target: string;
  initError?: string;
}

export interface SearchMatch {
  index: number;
  score: number;
}

export interface CacheEntryMeta {
  key: string;
  timestamp_ms: number;
  byte_size: number;
  ttl_ms?: number;
}

export interface CacheEvictionPlan {
  evict_keys: string[];
  kept_count: number;
  projected_bytes: number;
}

export interface IdSetDiff {
  added_indices: number[];
  removed_indices: number[];
  unchanged_count: number;
}
