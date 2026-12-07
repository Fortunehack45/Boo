import { getClientIp, logSecurityEvent } from '../services/securityLogger.js';

/**
 * Lightweight serverless-friendly sliding-window rate limiter.
 * Supports per-IP and per-user buckets with automatic memory pruning.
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

  return function rateLimitMiddleware(req, res, next) {
    // Allow isolated automated tests to disable rate limiting unless explicitly testing it
    if (process.env.DISABLE_RATE_LIMITS === '1' && !req.headers['x-test-rate-limit']) {
      return next();
    }

    const now = Date.now();
    prune(now);

    const key = keyFn
      ? keyFn(req)
      : `${name}:${req.user?.id || getClientIp(req)}`;
    const cutoff = now - windowMs;
    const existing = (buckets.get(key) || []).filter((t) => t > cutoff);
    existing.push(now);
    buckets.set(key, existing);

    const remaining = Math.max(0, max - existing.length);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.length > max) {
      if (db) {
        void logSecurityEvent(db, {
          eventType: monitorOnly ? 'SOS_HIGH_FREQUENCY' : 'RATE_LIMIT_EXCEEDED',
          severity: monitorOnly ? 'warn' : 'medium',
          req,
          detail: { limiter: name, count: existing.length, max, windowMs },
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
