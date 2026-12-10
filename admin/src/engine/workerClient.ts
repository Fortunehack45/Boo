interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timer: number;
}

class AdminWasmWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private initPromise: Promise<{ version: string; target: string }> | null = null;
  private broken = false;

  isSupported(): boolean {
    return (
      typeof Worker !== 'undefined' &&
      typeof WebAssembly !== 'undefined' &&
      typeof WebAssembly.instantiate === 'function'
    );
  }

  private terminateAndRejectAll(err: Error) {
    this.broken = true;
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

  private getWorker(): Worker {
    if (this.broken) {
      throw new Error('Boo Engine worker previously failed');
    }
    if (!this.worker) {
      this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (
        event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>
      ) => {
        const msg = event.data;
        if (!msg || typeof msg.id !== 'number') return;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        window.clearTimeout(entry.timer);
        this.pending.delete(msg.id);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error || 'Worker call failed'));
        }
      };
      this.worker.onerror = () => {
        this.terminateAndRejectAll(new Error('Boo Engine worker encountered an error'));
      };
    }
    return this.worker;
  }

  async warmup(): Promise<{ version: string; target: string }> {
    if (!this.isSupported()) {
      throw new Error('WebAssembly or Web Workers not supported');
    }
    if (!this.initPromise) {
      this.initPromise = this.call<{ version: string; target: string }>('warmup', {}, 8000).catch(
        (err) => {
          this.initPromise = null;
          throw err;
        }
      );
    }
    return this.initPromise;
  }

  call<T>(op: string, payload: Record<string, unknown>, timeoutMs = 10_000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let w: Worker;
      try {
        w = this.getWorker();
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
        w.postMessage({ id, op, payload });
      } catch (err) {
        window.clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }
}

export const adminWasmWorker = new AdminWasmWorkerClient();
