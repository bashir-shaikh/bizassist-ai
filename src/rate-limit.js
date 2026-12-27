'use strict';
/** Tiny fixed-window in-memory rate limiter (per key). Suitable for a
 * single free-tier instance; move to a shared store when scaling out. */
function rateLimit({ windowMs, max, keyFn }) {
  const hits = new Map();
  return (req, res, next) => {
    const key = keyFn ? keyFn(req) : (req.ip || 'unknown');
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) { entry = { start: now, count: 0 }; hits.set(key, entry); }
    entry.count += 1;
    if (hits.size > 10000) { for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k); }
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.start + windowMs - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    }
    return next();
  };
}
module.exports = { rateLimit };
