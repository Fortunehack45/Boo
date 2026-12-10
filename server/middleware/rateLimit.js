import { getClientIp, logSecurityEvent } from '../services/securityLogger.js';
import { cacheService } from '../services/cacheService.js';

/**
 * Distributed & serverless-friendly sliding-window rate limiter.
 * Uses Redis/Valkey atomic INCR/EXPIRE via cacheService when configured,
 * with automatic bounded in-memory sliding-window fallback.
 */
export function createRateLimiter({
  db = null,
  name = 'default',
  windowMs = 60_000,
  max = 60,
  keyFn = null,
  monitorOnly = false,
  message = 'Too many requests. Please slow down and try again shortly.',
} = {}) {
  const buckets = new Map();
  let lastPrune = Date.now();

  function prune(now) {
    if (now - lastPrune < windowMs) return;
    lastPrune = now;
    const cutoff = now - windowMs;
    for (const [k, stamps] of buckets.entries()) {
      const kept = stamps.filter((t) => t > cutoff);
      if (kept.length === 0) buckets.delete(k);
      else buckets.set(k, kept);
    }
  }

  return async function rateLimitMiddleware(req, res, next) {
    // Allow isolated automated tests to disable rate limiting unless explicitly testing it
    if (process.env.DISABLE_RATE_LIMITS === '1' && !req.headers['x-test-rate-limit']) {
      return next();
    }

    const key = keyFn
      ? keyFn(req)
      : `${name}:${req.user?.id || getClientIp(req)}`;

    let count = 0;
    if (cacheService.isDistributed) {
      count = await cacheService.incrWindow(key, windowMs);
    } else {
      const now = Date.now();
      prune(now);
      const cutoff = now - windowMs;
      const existing = (buckets.get(key) || []).filter((t) => t > cutoff);
      existing.push(now);
      buckets.set(key, existing);
      count = existing.length;
    }

    const remaining = Math.max(0, max - count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (count > max) {
      if (db) {
        void logSecurityEvent(db, {
          eventType: monitorOnly ? 'SOS_HIGH_FREQUENCY' : 'RATE_LIMIT_EXCEEDED',
          severity: monitorOnly ? 'warn' : 'medium',
          req,
          detail: { limiter: name, count, max, windowMs },
        });
      }
      if (monitorOnly) {
        // Emergency SOS must NEVER be hard-blocked for legitimate users
        return next();
      }
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: message });
    }

    next();
  };
}
