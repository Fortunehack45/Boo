import {
  analyzePixelForensicsFallback,
  analyzePortraitFaceFallback,
  diffIdSetsFallback,
  orderCommentTreeFallback,
  planCacheEvictionFallback,
  rankFeedFallback,
  resizeRgbaFallback,
  scanMediaMetadataFallback,
  searchDocumentsFallback,
  serializeCsvFallback,
  tokenizePostTextFallback,
} from './fallback';
import {
  getNativePlugin,
  isAndroidNativeContext,
  probeAndroidNativeEngine,
  uint8ToBase64,
} from './nativeBridge';
import type {
  BooEngine,
  CacheEntryMeta,
  CacheEvictionPlan,
  CommentNodeInput,
  EngineCapabilities,
  FeedRankInput,
  FeedRankOptions,
  IdSetDiff,
  MediaKind,
  MediaMetadataScan,
  OrderedCommentNode,
  PixelForensicsResult,
  PortraitFaceResult,
  PostToken,
  SearchMatch,
} from './types';
import { wasmWorkerClient } from './workerClient';

const SUPPORTED_OPERATIONS = [
  'scanMediaMetadata',
  'analyzePixelForensics',
  'analyzePortraitFace',
  'resizeRgba',
  'rankFeed',
  'orderCommentTree',
  'searchDocuments',
  'tokenizePostText',
  'planCacheEviction',
  'diffIdSets',
  'serializeCsv',
];

function kindToCode(kind: MediaKind): number {
  if (kind === 'video') return 1;
  if (kind === 'audio') return 2;
  return 0;
}

function sliceMediaHeadTailForBridge(bytes: Uint8Array, kind: MediaKind): Uint8Array {
  const headCap = kind === 'video' ? 204_800 : 163_840;
  const tailCap = kind === 'video' ? 65_536 : 32_768;
  if (bytes.length <= headCap + tailCap) {
    return new Uint8Array(bytes);
  }
  // Stitch head + "\n" + tail so only ~270 KB ever crosses Web Worker / JNI for up to 75 MB videos!
  const out = new Uint8Array(headCap + 1 + tailCap);
  out.set(bytes.subarray(0, headCap), 0);
  out[headCap] = 0x0a;
  out.set(bytes.subarray(bytes.length - tailCap), headCap + 1);
  return out;
}

function parseWrappedNativeJson<T>(raw: string): T {
  const parsed = JSON.parse(raw) as { ok: boolean; data?: T; error?: string };
  if (!parsed.ok) {
    throw new Error(parsed.error || 'Native engine returned an error');
  }
  return parsed.data as T;
}

class BooPerformanceEngine implements BooEngine {
  private initPromise: Promise<EngineCapabilities> | null = null;
  private capabilities: EngineCapabilities = {
    initialized: false,
    wasmAvailable: false,
    nativeAvailable: false,
    activeBackend: 'js-fallback',
    engineVersion: '0.1.0',
    target: 'js-fallback',
    supportedOperations: SUPPORTED_OPERATIONS,
  };

  async initialize(): Promise<EngineCapabilities> {
    if (this.capabilities.initialized) return this.capabilities;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        if (isAndroidNativeContext()) {
          const native = await probeAndroidNativeEngine();
          if (native.available) {
            this.capabilities = {
              initialized: true,
              wasmAvailable: false,
              nativeAvailable: true,
              activeBackend: 'android-native',
              engineVersion: native.version || '0.1.0',
              target: native.target || 'aarch64-linux-android',
              supportedOperations: SUPPORTED_OPERATIONS,
            };
            return this.capabilities;
          }
          // Fall through cleanly if native library unavailable on an ABI/device
        }

        const wasmOk = await wasmWorkerClient.initialize();
        if (wasmOk) {
          this.capabilities = {
            initialized: true,
            wasmAvailable: true,
            nativeAvailable: false,
            activeBackend: 'web-wasm',
            engineVersion: '0.1.0',
            target: 'wasm32-unknown-unknown',
            supportedOperations: SUPPORTED_OPERATIONS,
          };
          return this.capabilities;
        }

        this.capabilities = {
          initialized: true,
          wasmAvailable: false,
          nativeAvailable: false,
          activeBackend: 'js-fallback',
          engineVersion: '0.1.0',
          target: 'js-fallback',
          supportedOperations: SUPPORTED_OPERATIONS,
          initError: wasmWorkerClient.getLastError() || undefined,
        };
        return this.capabilities;
      })();
    }
    return this.initPromise;
  }

  isAvailable(): boolean {
    return this.capabilities.nativeAvailable || this.capabilities.wasmAvailable;
  }

  getCapabilities(): EngineCapabilities {
    return this.capabilities;
  }

  async scanMediaMetadata(
    bytes: Uint8Array,
    kind: MediaKind,
    filename: string
  ): Promise<MediaMetadataScan> {
    const compact = sliceMediaHeadTailForBridge(bytes, kind);
    const kindCode = kindToCode(kind);
    try {
      const caps = await this.initialize();
      const plugin = caps.nativeAvailable ? getNativePlugin() : null;
      if (plugin) {
        const res = await plugin.scanMediaMetadata({
          bytesBase64: uint8ToBase64(compact),
          kind: kindCode,
          filename,
        });
        return parseWrappedNativeJson<MediaMetadataScan>(res.resultJson);
      }
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<MediaMetadataScan>(
          'scanMediaMetadata',
          { bytes: compact, kind: kindCode, filename },
          [compact.buffer]
        );
      }
    } catch {
      // Automatic fallback on any FFI/WASM error
    }
    return scanMediaMetadataFallback(bytes, kind, filename);
  }

  async analyzePixelForensics(
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    naturalWidth: number,
    naturalHeight: number,
    hasCameraExif: boolean
  ): Promise<PixelForensicsResult> {
    const copy = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength).slice();
    try {
      const caps = await this.initialize();
      const plugin = caps.nativeAvailable ? getNativePlugin() : null;
      if (plugin) {
        const res = await plugin.analyzePixelForensics({
          rgbaBase64: uint8ToBase64(copy),
          width,
          height,
          naturalWidth,
          naturalHeight,
          hasCameraExif,
        });
        return parseWrappedNativeJson<PixelForensicsResult>(res.resultJson);
      }
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<PixelForensicsResult>(
          'analyzePixelForensics',
          { rgba: copy, width, height, naturalWidth, naturalHeight, hasCameraExif },
          [copy.buffer]
        );
      }
    } catch {
      // Automatic fallback
    }
    return analyzePixelForensicsFallback(rgba, width, height, naturalWidth, naturalHeight, hasCameraExif);
  }

  async analyzePortraitFace(
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number
  ): Promise<PortraitFaceResult> {
    const copy = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength).slice();
    try {
      const caps = await this.initialize();
      const plugin = caps.nativeAvailable ? getNativePlugin() : null;
      if (plugin) {
        const res = await plugin.analyzePortraitFace({
          rgbaBase64: uint8ToBase64(copy),
          width,
          height,
        });
        return parseWrappedNativeJson<PortraitFaceResult>(res.resultJson);
      }
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<PortraitFaceResult>(
          'analyzePortraitFace',
          { rgba: copy, width, height },
          [copy.buffer]
        );
      }
    } catch {
      // Automatic fallback
    }
    return analyzePortraitFaceFallback(rgba, width, height);
  }

  async resizeRgba(
    rgba: Uint8Array | Uint8ClampedArray,
    srcW: number,
    srcH: number,
    dstW: number,
    dstH: number
  ): Promise<Uint8Array> {
    const copy = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength).slice();
    try {
      const caps = await this.initialize();
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<Uint8Array>(
          'resizeRgba',
          { rgba: copy, srcW, srcH, dstW, dstH },
          [copy.buffer]
        );
      }
    } catch {
      // Automatic fallback
    }
    return resizeRgbaFallback(rgba, srcW, srcH, dstW, dstH);
  }

  async rankFeed(items: FeedRankInput[], options: FeedRankOptions = {}): Promise<number[]> {
    // Benchmark-verified break-even: JSON serde over worker/FFI exceeds V8 Array.sort below ~5,000 items
    if (items.length < 5000) {
      return rankFeedFallback(items, options);
    }
    const payloadJson = JSON.stringify({ items, options });
    try {
      const caps = await this.initialize();
      const plugin = caps.nativeAvailable ? getNativePlugin() : null;
      if (plugin) {
        const res = await plugin.rankFeed({ payloadJson });
        return parseWrappedNativeJson<number[]>(res.resultJson);
      }
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<number[]>('rankFeed', { payloadJson });
      }
    } catch {
      // Automatic fallback
    }
    return rankFeedFallback(items, options);
  }

  async orderCommentTree(nodes: CommentNodeInput[]): Promise<OrderedCommentNode[]> {
    if (nodes.length < 1500) {
      return orderCommentTreeFallback(nodes);
    }
    try {
      const caps = await this.initialize();
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<OrderedCommentNode[]>('orderCommentTree', {
          nodesJson: JSON.stringify(nodes),
        });
      }
    } catch {
      // Automatic fallback
    }
    return orderCommentTreeFallback(nodes);
  }

  async searchDocuments(
    query: string,
    documents: string[],
    limit = 0
  ): Promise<SearchMatch[]> {
    // Benchmark-verified break-even: keep instant V8 search below 2,500 docs; offload larger corpora to worker
    if (documents.length < 2500) {
      return searchDocumentsFallback(query, documents, limit);
    }
    try {
      const caps = await this.initialize();
      const docsJson = JSON.stringify(documents);
      const plugin = caps.nativeAvailable ? getNativePlugin() : null;
      if (plugin) {
        const res = await plugin.searchDocuments({ query, docsJson, limit });
        return parseWrappedNativeJson<SearchMatch[]>(res.resultJson);
      }
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<SearchMatch[]>('searchDocuments', {
          query,
          docsJson,
          limit,
        });
      }
    } catch {
      // Automatic fallback
    }
    return searchDocumentsFallback(query, documents, limit);
  }

  async tokenizePostText(text: string): Promise<PostToken[]> {
    if (text.length < 4096) {
      return tokenizePostTextFallback(text);
    }
    try {
      const caps = await this.initialize();
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<PostToken[]>('tokenizePostText', { text });
      }
    } catch {
      // Automatic fallback
    }
    return tokenizePostTextFallback(text);
  }

  async planCacheEviction(
    entries: CacheEntryMeta[],
    maxTotalBytes: number,
    maxEntries: number,
    nowMs = Date.now()
  ): Promise<CacheEvictionPlan> {
    // Benchmark-verified break-even: 200-entry eviction is 0.020ms in JS vs 0.226ms over JSON/WASM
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
      const plugin = caps.nativeAvailable ? getNativePlugin() : null;
      if (plugin) {
        const res = await plugin.planCacheEviction({ payloadJson });
        return parseWrappedNativeJson<CacheEvictionPlan>(res.resultJson);
      }
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<CacheEvictionPlan>('planCacheEviction', { payloadJson });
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
      const plugin = caps.nativeAvailable ? getNativePlugin() : null;
      if (plugin) {
        const res = await plugin.diffIdSets({ payloadJson });
        return parseWrappedNativeJson<IdSetDiff>(res.resultJson);
      }
      if (caps.wasmAvailable) {
        return await wasmWorkerClient.call<IdSetDiff>('diffIdSets', { payloadJson });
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
        return await wasmWorkerClient.call<string>('serializeCsv', { payloadJson });
      }
    } catch {
      // Automatic fallback
    }
    return serializeCsvFallback(headers, rows);
  }
}

export const booEngine: BooEngine = new BooPerformanceEngine();
export type * from './types';
