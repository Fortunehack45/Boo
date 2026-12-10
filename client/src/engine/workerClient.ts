interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timer: number;
}

interface WorkerResponseMsg {
  id: number;
  ok: boolean;
  data?: unknown;
  error?: string;
}

class BooWasmWorkerClient {
  private worker: Worker | null = null;
  private initPromise: Promise<boolean> | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private healthy = false;
  private lastError = '';

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof Worker !== 'undefined' &&
      typeof WebAssembly === 'object' &&
      typeof WebAssembly.instantiate === 'function'
    );
  }

  isHealthy(): boolean {
    return this.healthy;
  }

  getLastError(): string {
    return this.lastError;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (event: MessageEvent<WorkerResponseMsg>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== 'number') return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      window.clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.data);
      else entry.reject(new Error(msg.error || 'WASM engine error'));
    };
    w.onerror = (err) => {
      this.healthy = false;
      this.lastError = err.message || 'WebAssembly worker error';
      this.rejectAllAndDispose(new Error(this.lastError));
    };
    this.worker = w;
    return w;
  }

  private rejectAllAndDispose(err: Error) {
    for (const entry of this.pending.values()) {
      window.clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
    this.initPromise = null;
  }

  async initialize(): Promise<boolean> {
    if (this.healthy && this.worker) return true;
    if (!this.isSupported()) {
      this.lastError = 'Web Workers or WebAssembly unsupported in this browser.';
      return false;
    }
    if (!this.initPromise) {
      this.initPromise = this.call('init', {}, undefined, 8000)
        .then(() => {
          this.healthy = true;
          this.lastError = '';
          return true;
        })
        .catch((err) => {
          this.healthy = false;
          this.lastError = err instanceof Error ? err.message : 'WASM initialization failed';
          this.rejectAllAndDispose(new Error(this.lastError));
          return false;
        });
    }
    return this.initPromise;
  }

  call<T>(
    op: string,
    payload: Record<string, unknown>,
    transfer?: Transferable[],
    timeoutMs = 10_000
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let worker: Worker;
      try {
        worker = this.ensureWorker();
      } catch (err) {
        reject(err);
        return;
      }
      const id = this.nextId++;
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`WASM worker operation "${op}" timed out.`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });
      try {
        if (transfer && transfer.length > 0) {
          worker.postMessage({ id, op, payload }, transfer);
        } else {
          worker.postMessage({ id, op, payload });
        }
      } catch (err) {
        window.clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }
}

export const wasmWorkerClient = new BooWasmWorkerClient();
