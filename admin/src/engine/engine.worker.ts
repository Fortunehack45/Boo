import initWasm, {
  diff_id_sets_json,
  engine_info_json,
  plan_cache_eviction_json,
  search_documents_json,
  serialize_csv_json,
} from './wasm-pkg/boo_engine_web.js';

interface WorkerRequest {
  id: number;
  op: string;
  payload: Record<string, unknown>;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown): void;
}

const workerScope = self as unknown as WorkerScope;

let wasmInitPromise: Promise<{ version: string; target: string }> | null = null;

function unwrapJson<T>(raw: string): T {
  const parsed = JSON.parse(raw) as { ok: boolean; data?: T; error?: string };
  if (!parsed.ok) {
    throw new Error(parsed.error || 'Boo Engine execution error');
  }
  return parsed.data as T;
}

async function ensureWasmReady(): Promise<{ version: string; target: string }> {
  if (!wasmInitPromise) {
    wasmInitPromise = (async () => {
      await initWasm();
      return unwrapJson<{ version: string; target: string }>(engine_info_json());
    })().catch((err) => {
      wasmInitPromise = null;
      throw err;
    });
  }
  return wasmInitPromise;
}

workerScope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, op, payload } = event.data;
  try {
    const info = await ensureWasmReady();
    if (op === 'warmup') {
      workerScope.postMessage({ id, ok: true, result: info });
      return;
    }

    let rawResult: string;
    switch (op) {
      case 'searchDocuments':
        rawResult = search_documents_json(
          String(payload.query || ''),
          String(payload.docsJson || '[]'),
          Number(payload.limit || 0)
        );
        break;
      case 'planCacheEviction':
        rawResult = plan_cache_eviction_json(String(payload.payloadJson || '{}'));
        break;
      case 'diffIdSets':
        rawResult = diff_id_sets_json(String(payload.payloadJson || '{}'));
        break;
      case 'serializeCsv':
        rawResult = serialize_csv_json(String(payload.payloadJson || '{}'));
        break;
      default:
        throw new Error(`Unsupported Boo Engine worker op: ${op}`);
    }

    workerScope.postMessage({ id, ok: true, result: unwrapJson(rawResult) });
  } catch (err) {
    workerScope.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
