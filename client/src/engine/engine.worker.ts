import initWasm, {
  analyze_pixel_forensics_json,
  analyze_portrait_face_json,
  diff_id_sets_json,
  engine_info_json,
  order_comment_tree_json,
  plan_cache_eviction_json,
  rank_feed_json,
  resize_rgba_bilinear,
  scan_media_metadata_json,
  search_documents_json,
  serialize_csv_json,
  tokenize_post_text_json,
} from './wasm-pkg/boo_engine_web';

interface WorkerScope {
  onmessage: ((ev: MessageEvent) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as WorkerScope;

interface WorkerRpcRequest {
  id: number;
  op: string;
  payload: Record<string, unknown>;
}

let wasmInitPromise: Promise<void> | null = null;

async function ensureWasmReady(): Promise<void> {
  if (!wasmInitPromise) {
    wasmInitPromise = initWasm()
      .then(() => undefined)
      .catch((err) => {
        wasmInitPromise = null;
        throw err;
      });
  }
  return wasmInitPromise;
}

function unwrapJson<T>(raw: string): T {
  const parsed = JSON.parse(raw) as { ok: boolean; data?: T; error?: string };
  if (!parsed.ok) {
    throw new Error(parsed.error || 'WASM engine returned an error.');
  }
  return parsed.data as T;
}

workerScope.onmessage = async (event: MessageEvent) => {
  const req = event.data as WorkerRpcRequest;
  if (!req || typeof req.id !== 'number') return;

  try {
    await ensureWasmReady();

    if (req.op === 'init') {
      const info = unwrapJson(engine_info_json());
      workerScope.postMessage({ id: req.id, ok: true, data: info });
      return;
    }

    if (req.op === 'scanMediaMetadata') {
      const bytes = req.payload.bytes as Uint8Array;
      const kind = Number(req.payload.kind || 0);
      const filename = String(req.payload.filename || '');
      const data = unwrapJson(scan_media_metadata_json(bytes, kind, filename));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'analyzePixelForensics') {
      const rgba = req.payload.rgba as Uint8Array;
      const width = Number(req.payload.width);
      const height = Number(req.payload.height);
      const naturalWidth = Number(req.payload.naturalWidth);
      const naturalHeight = Number(req.payload.naturalHeight);
      const hasCameraExif = Boolean(req.payload.hasCameraExif);
      const data = unwrapJson(
        analyze_pixel_forensics_json(rgba, width, height, naturalWidth, naturalHeight, hasCameraExif)
      );
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'analyzePortraitFace') {
      const rgba = req.payload.rgba as Uint8Array;
      const width = Number(req.payload.width);
      const height = Number(req.payload.height);
      const data = unwrapJson(analyze_portrait_face_json(rgba, width, height));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'resizeRgba') {
      const rgba = req.payload.rgba as Uint8Array;
      const srcW = Number(req.payload.srcW);
      const srcH = Number(req.payload.srcH);
      const dstW = Number(req.payload.dstW);
      const dstH = Number(req.payload.dstH);
      const out = resize_rgba_bilinear(rgba, srcW, srcH, dstW, dstH);
      const copy = new Uint8Array(out);
      workerScope.postMessage({ id: req.id, ok: true, data: copy }, [copy.buffer]);
      return;
    }

    if (req.op === 'rankFeed') {
      const data = unwrapJson(rank_feed_json(String(req.payload.payloadJson)));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'orderCommentTree') {
      const data = unwrapJson(order_comment_tree_json(String(req.payload.nodesJson)));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'searchDocuments') {
      const query = String(req.payload.query || '');
      const docsJson = String(req.payload.docsJson || '[]');
      const limit = Number(req.payload.limit || 0);
      const data = unwrapJson(search_documents_json(query, docsJson, limit));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'tokenizePostText') {
      const data = unwrapJson(tokenize_post_text_json(String(req.payload.text || '')));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'planCacheEviction') {
      const data = unwrapJson(plan_cache_eviction_json(String(req.payload.payloadJson)));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'diffIdSets') {
      const data = unwrapJson(diff_id_sets_json(String(req.payload.payloadJson)));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    if (req.op === 'serializeCsv') {
      const data = unwrapJson(serialize_csv_json(String(req.payload.payloadJson)));
      workerScope.postMessage({ id: req.id, ok: true, data });
      return;
    }

    workerScope.postMessage({ id: req.id, ok: false, error: `Unknown worker operation: ${req.op}` });
  } catch (err) {
    workerScope.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'WASM worker execution failed',
    });
  }
};
