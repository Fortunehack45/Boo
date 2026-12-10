import net from 'node:net';
import tls from 'node:tls';

/**
 * Distributed Cache & Sliding-Window Counter Service
 * --------------------------------------------------
 * Zero-dependency Valkey/Redis RESP2 client over REDIS_URL / VALKEY_URL
 * with automatic bounded in-memory LRU + TTL fallback so local dev, tests,
 * and single-instance deployments work seamlessly without external services.
 */

const DEFAULT_MAX_MEMORY_ENTRIES = 5000;
const REDIS_COMMAND_TIMEOUT_MS = 400;

class MemoryCache {
  constructor(maxEntries = DEFAULT_MAX_MEMORY_ENTRIES) {
    this.maxEntries = maxEntries;
    this.store = new Map();
    this.rateWindows = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlSec = 30) {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    const expiresAt = ttlSec > 0 ? Date.now() + ttlSec * 1000 : 0;
    this.store.set(key, { value, expiresAt });
  }

  del(key) {
    this.store.delete(key);
  }

  delPrefix(prefix) {
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) this.store.delete(k);
    }
  }

  incrWindow(key, windowMs) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = this.rateWindows.get(key) || [];
    const kept = prev.filter((t) => t > cutoff);
    kept.push(now);
    this.rateWindows.set(key, kept);
    if (this.rateWindows.size > 20000) {
      for (const [k, list] of this.rateWindows.entries()) {
        if (!list.some((t) => t > cutoff)) this.rateWindows.delete(k);
        if (this.rateWindows.size <= 15000) break;
      }
    }
    return kept.length;
  }
}

function encodeRespCommand(args) {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const buf = Buffer.from(String(arg), 'utf8');
    out += `$${buf.length}\r\n${buf.toString('utf8')}\r\n`;
  }
  return out;
}

class MinimalRespClient {
  constructor(urlStr) {
    this.url = new URL(urlStr);
    this.socket = null;
    this.connecting = null;
    this.buffer = Buffer.alloc(0);
    this.queue = [];
    this.ready = false;
    this.lastError = null;
  }

  async connect() {
    if (this.ready && this.socket && !this.socket.destroyed) return;
    if (this.connecting) return this.connecting;

    this.connecting = new Promise((resolve, reject) => {
      const port = Number(this.url.port || (this.url.protocol === 'rediss:' ? 6380 : 6379));
      const host = this.url.hostname || '127.0.0.1';
      const isTls = this.url.protocol === 'rediss:' || this.url.protocol === 'valkeys:';
      const sock = isTls
        ? tls.connect({ host, port, servername: host })
        : net.createConnection({ host, port });

      const timer = setTimeout(() => {
        sock.destroy(new Error('Redis/Valkey connect timeout'));
      }, 1500);

      sock.on('connect', async () => {
        clearTimeout(timer);
        this.socket = sock;
        this.buffer = Buffer.alloc(0);
        try {
          if (this.url.password) {
            const authArgs = this.url.username
              ? ['AUTH', decodeURIComponent(this.url.username), decodeURIComponent(this.url.password)]
              : ['AUTH', decodeURIComponent(this.url.password)];
            await this.sendRaw(authArgs);
          }
          const dbIndex = this.url.pathname && this.url.pathname.length > 1 ? Number(this.url.pathname.slice(1)) : 0;
          if (Number.isInteger(dbIndex) && dbIndex > 0) {
            await this.sendRaw(['SELECT', String(dbIndex)]);
          }
          this.ready = true;
          this.lastError = null;
          resolve();
        } catch (err) {
          this.lastError = err?.message || String(err);
          sock.destroy();
          reject(err);
        }
      });

      sock.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        this.drainResponses();
      });

      sock.on('error', (err) => {
        clearTimeout(timer);
        this.lastError = err?.message || String(err);
        this.ready = false;
        this.flushErrors(err);
        reject(err);
      });

      sock.on('close', () => {
        this.ready = false;
        this.socket = null;
        this.flushErrors(new Error('Redis/Valkey connection closed'));
      });
    }).finally(() => {
      this.connecting = null;
    });

    return this.connecting;
  }

  flushErrors(err) {
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      clearTimeout(item.timer);
      item.reject(err);
    }
  }

  tryParseOne() {
    if (this.buffer.length === 0) return null;
    const prefix = String.fromCharCode(this.buffer[0]);
    const crlf = this.buffer.indexOf('\r\n');
    if (crlf === -1) return null;

    if (prefix === '+' || prefix === '-' || prefix === ':') {
      const line = this.buffer.subarray(1, crlf).toString('utf8');
      this.buffer = this.buffer.subarray(crlf + 2);
      if (prefix === '-') return { err: new Error(line) };
      if (prefix === ':') return { val: Number(line) };
      return { val: line };
    }

    if (prefix === '$') {
      const len = Number(this.buffer.subarray(1, crlf).toString('utf8'));
      if (len === -1) {
        this.buffer = this.buffer.subarray(crlf + 2);
        return { val: null };
      }
      const needed = crlf + 2 + len + 2;
      if (this.buffer.length < needed) return null;
      const str = this.buffer.subarray(crlf + 2, crlf + 2 + len).toString('utf8');
      this.buffer = this.buffer.subarray(needed);
      return { val: str };
    }

    // Unsupported complex RESP types default to line skip
    this.buffer = this.buffer.subarray(crlf + 2);
    return { val: null };
  }

  drainResponses() {
    while (this.queue.length > 0) {
      const parsed = this.tryParseOne();
      if (!parsed) break;
      const item = this.queue.shift();
      clearTimeout(item.timer);
      if (parsed.err) item.reject(parsed.err);
      else item.resolve(parsed.val);
    }
  }

  sendRaw(args) {
    return new Promise((resolve, reject) => {
      if (!this.socket || this.socket.destroyed) {
        return reject(new Error('Redis/Valkey socket not open'));
      }
      const timer = setTimeout(() => {
        const idx = this.queue.findIndex((q) => q.resolve === resolve);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(new Error('Redis/Valkey command timeout'));
      }, REDIS_COMMAND_TIMEOUT_MS);
      this.queue.push({ resolve, reject, timer });
      this.socket.write(encodeRespCommand(args));
    });
  }

  async command(args) {
    await this.connect();
    return this.sendRaw(args);
  }
}

export function createCacheService() {
  const mem = new MemoryCache();
  const redisUrl = (process.env.REDIS_URL || process.env.VALKEY_URL || '').trim();
  const client = redisUrl ? new MinimalRespClient(redisUrl) : null;
  let metrics = { hits: 0, misses: 0, remoteErrors: 0 };

  return {
    isDistributed: Boolean(client),
    async get(key) {
      const memHit = mem.get(key);
      if (memHit !== null) {
        metrics.hits += 1;
        return memHit;
      }
      if (!client) {
        metrics.misses += 1;
        return null;
      }
      try {
        const raw = await client.command(['GET', key]);
        if (raw == null) {
          metrics.misses += 1;
          return null;
        }
        const parsed = JSON.parse(raw);
        mem.set(key, parsed, 10);
        metrics.hits += 1;
        return parsed;
      } catch {
        metrics.remoteErrors += 1;
        metrics.misses += 1;
        return null;
      }
    },

    async set(key, value, ttlSec = 30) {
      mem.set(key, value, ttlSec);
      if (!client) return;
      try {
        await client.command(['SET', key, JSON.stringify(value), 'EX', String(Math.max(1, Math.round(ttlSec)))]);
      } catch {
        metrics.remoteErrors += 1;
      }
    },

    async getOrSet(key, ttlSec, loaderFn) {
      const cached = await this.get(key);
      if (cached !== null && cached !== undefined) return cached;
      if (!this._inFlight) this._inFlight = new Map();
      if (this._inFlight.has(key)) return this._inFlight.get(key);
      const p = Promise.resolve()
        .then(() => loaderFn())
        .then(async (val) => {
          if (val !== null && val !== undefined) {
            await this.set(key, val, ttlSec);
          }
          return val;
        })
        .finally(() => {
          this._inFlight.delete(key);
        });
      this._inFlight.set(key, p);
      return p;
    },

    async del(key) {
      mem.del(key);
      if (!client) return;
      try {
        await client.command(['DEL', key]);
      } catch {
        metrics.remoteErrors += 1;
      }
    },

    delPrefix(prefix) {
      mem.delPrefix(prefix);
    },

    async incrWindow(key, windowMs) {
      if (client) {
        try {
          const bucketSec = Math.max(1, Math.ceil(windowMs / 1000));
          const bucketKey = `rl:${key}:${Math.floor(Date.now() / windowMs)}`;
          const count = await client.command(['INCR', bucketKey]);
          if (Number(count) === 1) {
            await client.command(['EXPIRE', bucketKey, String(bucketSec + 5)]);
          }
          return Number(count || 1);
        } catch {
          metrics.remoteErrors += 1;
        }
      }
      return mem.incrWindow(key, windowMs);
    },

    async getStatus() {
      let remoteConnected = false;
      if (client) {
        try {
          const pong = await client.command(['PING']);
          remoteConnected = pong === 'PONG';
        } catch {
          remoteConnected = false;
        }
      }
      return {
        backend: client ? 'valkey-redis' : 'memory',
        distributedConfigured: Boolean(client),
        remoteConnected,
        memoryEntries: mem.store.size,
        hits: metrics.hits,
        misses: metrics.misses,
        remoteErrors: metrics.remoteErrors,
      };
    },
  };
}

export const cacheService = createCacheService();
