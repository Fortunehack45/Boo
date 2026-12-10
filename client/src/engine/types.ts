export type MediaKind = 'image' | 'video' | 'audio';

export type EngineBackend = 'android-native' | 'web-wasm' | 'js-fallback';

export interface EngineCapabilities {
  initialized: boolean;
  wasmAvailable: boolean;
  nativeAvailable: boolean;
  activeBackend: EngineBackend;
  engineVersion: string;
  target: string;
  supportedOperations: string[];
  initError?: string;
}

export interface MediaMetadataScan {
  ai_tag: string | null;
  has_camera_exif: boolean;
}

export interface PixelForensicsResult {
  ai_score: number;
  signals: string[];
}

export interface PortraitFaceResult {
  face_detected: boolean;
  method: string;
  reason?: string | null;
}

export type FeedRankMode = 'trending' | 'engagement' | 'recent';

export interface FeedRankInput {
  id: string;
  original_post_id?: string | null;
  created_at_ms: number;
  views_count: number;
  likes_count: number;
  reposts_count?: number;
  comments_count?: number;
  author_verified?: boolean;
  subscribers_only?: boolean;
}

export interface FeedRankOptions {
  mode?: FeedRankMode;
  dedupe?: boolean;
  verified_only?: boolean;
  exclude_subscribers_only?: boolean;
  limit?: number;
}

export interface CommentNodeInput {
  id: string;
  parent_comment_id?: string | null;
}

export interface OrderedCommentNode {
  index: number;
  depth: number;
}

export interface SearchMatch {
  index: number;
  score: number;
}

export type PostTokenKind =
  | 'text'
  | 'url'
  | 'mention'
  | 'hashtag'
  | 'cashtag'
  | 'custom_emoji';

export interface PostToken {
  kind: PostTokenKind;
  raw: string;
  value: string;
  trailing?: string;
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

export interface BooEngine {
  initialize(): Promise<EngineCapabilities>;
  isAvailable(): boolean;
  getCapabilities(): EngineCapabilities;
  scanMediaMetadata(bytes: Uint8Array, kind: MediaKind, filename: string): Promise<MediaMetadataScan>;
  analyzePixelForensics(
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    naturalWidth: number,
    naturalHeight: number,
    hasCameraExif: boolean
  ): Promise<PixelForensicsResult>;
  analyzePortraitFace(
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number
  ): Promise<PortraitFaceResult>;
  resizeRgba(
    rgba: Uint8Array | Uint8ClampedArray,
    srcW: number,
    srcH: number,
    dstW: number,
    dstH: number
  ): Promise<Uint8Array>;
  rankFeed(items: FeedRankInput[], options?: FeedRankOptions): Promise<number[]>;
  orderCommentTree(nodes: CommentNodeInput[]): Promise<OrderedCommentNode[]>;
  searchDocuments(query: string, documents: string[], limit?: number): Promise<SearchMatch[]>;
  tokenizePostText(text: string): Promise<PostToken[]>;
  planCacheEviction(
    entries: CacheEntryMeta[],
    maxTotalBytes: number,
    maxEntries: number,
    nowMs?: number
  ): Promise<CacheEvictionPlan>;
  diffIdSets(prev: string[], next: string[]): Promise<IdSetDiff>;
  serializeCsv(headers: string[], rows: string[][]): Promise<string>;
}
