'use strict';
/** Central environment configuration. Safe production defaults:
 * demo seeding OFF in production unless SEED_DEMO=true; no placeholder
 * support email (omitted unless SUPPORT_EMAIL is set). */
function bool(v, fb) { if (v === undefined || v === '') return fb; return ['1','true','yes','on'].includes(String(v).toLowerCase()); }
function int(v, fb) { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : fb; }
function loadConfig(overrides = {}) {
  const env = overrides.env || process.env.NODE_ENV || 'development';
  const isProduction = env === 'production';
  const config = {
    env, isProduction,
    port: int(process.env.PORT, 3000),
    databaseUrl: process.env.DATABASE_URL || '',
    dbPath: process.env.DB_PATH || 'data/bizassist.db',
    seedDemo: bool(process.env.SEED_DEMO, !isProduction),
    appUrl: (process.env.APP_URL || '').replace(/\/$/, ''),
    supportEmail: process.env.SUPPORT_EMAIL || '',
    trustProxy: bool(process.env.TRUST_PROXY, isProduction),
    sessionTtlDays: int(process.env.SESSION_TTL_DAYS, 30),
    databaseSsl: process.env.DATABASE_SSL || '',
    maxUploadBytes: int(process.env.MAX_UPLOAD_BYTES, 5 * 1024 * 1024),
    rateLimits: {
      auth: { windowMs: 15*60*1000, max: int(process.env.RATE_LIMIT_AUTH_MAX, 30) },
      chat: { windowMs: 60*1000, max: int(process.env.RATE_LIMIT_CHAT_MAX, 60) },
      action: { windowMs: 60*60*1000, max: int(process.env.RATE_LIMIT_ACTION_MAX, 60) },
    },
  };
  return { ...config, ...overrides, rateLimits: { ...config.rateLimits, ...(overrides.rateLimits || {}) } };
}
module.exports = { loadConfig };
