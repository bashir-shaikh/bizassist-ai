'use strict';
/**
 * Persistence with two interchangeable backends behind one async API:
 * PostgreSQL when DATABASE_URL is set (Neon in production), otherwise
 * SQLite via node:sqlite for local dev/tests. SQL is written once in
 * Postgres style ($1, $2, …), parameterised only; the SQLite adapter
 * translates placeholders. Timestamps are ISO-8601 text from the app.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { DEMO_BUSINESSES } = require('./seed-data');
const scrypt = promisify(crypto.scrypt);
const now = () => new Date().toISOString();

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}
function hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function publicId() { return 'biz-' + crypto.randomBytes(6).toString('hex'); }
function reference(prefix) { return prefix + '-' + crypto.randomBytes(3).toString('hex').toUpperCase(); }

function schemaSql(dialect) {
  const id = dialect === 'postgres' ? 'id SERIAL PRIMARY KEY' : 'id INTEGER PRIMARY KEY AUTOINCREMENT';
  return `
CREATE TABLE IF NOT EXISTS owners (
  ${id}, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, is_demo INTEGER DEFAULT 0, created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT '', expires_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS businesses (
  ${id},
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'other',
  description TEXT DEFAULT '', hours TEXT DEFAULT '', location TEXT DEFAULT '',
  contact TEXT DEFAULT '', languages TEXT DEFAULT 'English, Hindi, Hinglish',
  policies TEXT DEFAULT '', is_demo INTEGER DEFAULT 0,
  widget_name TEXT DEFAULT '', widget_greeting TEXT DEFAULT '',
  widget_colour TEXT DEFAULT '#6d28d9', widget_position TEXT DEFAULT 'right',
  created_at TEXT DEFAULT '', updated_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS services (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL, price REAL DEFAULT 0, description TEXT DEFAULT '',
  created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS knowledge (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT NOT NULL, keywords TEXT DEFAULT '',
  source TEXT DEFAULT 'Owner knowledge', created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS documents (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  filename TEXT NOT NULL, entry_count INTEGER DEFAULT 0, created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS conversations (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  visitor_id TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'ai',
  created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '',
  UNIQUE (business_id, visitor_id)
);
CREATE TABLE IF NOT EXISTS messages (
  ${id},
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL,
  sender TEXT NOT NULL, body TEXT NOT NULL, source TEXT DEFAULT '',
  kind TEXT DEFAULT 'chat', created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS leads (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  reference TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
  interest TEXT DEFAULT '', status TEXT DEFAULT 'new',
  follow_up_due TEXT DEFAULT '', created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS bookings (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  reference TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
  service TEXT DEFAULT '', preferred_time TEXT DEFAULT '', notes TEXT DEFAULT '',
  status TEXT DEFAULT 'requested', created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS tickets (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  reference TEXT NOT NULL, name TEXT DEFAULT '', phone TEXT DEFAULT '',
  kind TEXT DEFAULT 'complaint', details TEXT NOT NULL,
  status TEXT DEFAULT 'open', created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS unanswered (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  question TEXT NOT NULL, status TEXT DEFAULT 'pending',
  answer TEXT DEFAULT '', created_at TEXT DEFAULT '', answered_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS activity_log (
  ${id},
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  event TEXT NOT NULL, details TEXT DEFAULT '', created_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS evaluation_runs (
  ${id},
  owner_id INTEGER, total INTEGER DEFAULT 0, passed INTEGER DEFAULT 0,
  grounded_rate REAL DEFAULT 0, honesty_rate REAL DEFAULT 0,
  isolation_rate REAL DEFAULT 0, conversation_rate REAL DEFAULT 0,
  results TEXT DEFAULT '[]', created_at TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_businesses_owner ON businesses(owner_id);
CREATE INDEX IF NOT EXISTS idx_services_business ON services(business_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_business ON knowledge(business_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_leads_business ON leads(business_id);
CREATE INDEX IF NOT EXISTS idx_bookings_business ON bookings(business_id);
CREATE INDEX IF NOT EXISTS idx_tickets_business ON tickets(business_id);
CREATE INDEX IF NOT EXISTS idx_unanswered_business ON unanswered(business_id);
CREATE INDEX IF NOT EXISTS idx_activity_business ON activity_log(business_id);
`;
}

class Db {
  constructor(type, impl) { this.type = type; this.impl = impl; }
  async query(sql, params = []) {
    const clean = params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
    if (this.type === 'postgres') {
      const result = await this.impl.query(sql, clean);
      return { rows: result.rows || [], rowCount: result.rowCount ?? (result.rows || []).length };
    }
    const expanded = [];
    const translated = sql.replace(/\$(\d+)/g, (_m, n) => { expanded.push(clean[Number(n) - 1]); return '?'; });
    const stmt = this.impl.prepare(translated);
    if (/^\s*(SELECT|WITH|PRAGMA)/i.test(translated) || /\bRETURNING\b/i.test(translated)) {
      const rows = stmt.all(...expanded);
      return { rows, rowCount: rows.length };
    }
    const info = stmt.run(...expanded);
    return { rows: [], rowCount: Number(info.changes) };
  }
  async one(sql, params) { const { rows } = await this.query(sql, params); return rows[0] || null; }
  async all(sql, params) { return (await this.query(sql, params)).rows; }
  async init({ seedDemo = false } = {}) {
    if (this.type === 'sqlite') this.impl.exec('PRAGMA foreign_keys = ON;');
    for (const statement of schemaSql(this.type).split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
      await this.query(statement);
    }
    if (seedDemo) await seedDemoData(this);
    return this;
  }
  async close() {
    if (this.type === 'postgres') { if (this.impl.end) await this.impl.end(); }
    else if (this.impl.close) this.impl.close();
  }
}

function postgresSsl(config) {
  const url = config.databaseUrl || '';
  if (config.databaseSsl === 'false' || /sslmode=disable/.test(url)) return false;
  if (config.databaseSsl === 'true' || /sslmode=(require|verify)/.test(url)) return { rejectUnauthorized: false };
  if (/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url)) return false;
  return config.isProduction ? { rejectUnauthorized: false } : false;
}

function createDb({ config = {}, databaseUrl, dbPath, pgClient } = {}) {
  if (pgClient) return new Db('postgres', pgClient);
  const url = databaseUrl ?? config.databaseUrl;
  if (url) {
    const { Pool } = require('pg');
    const pool = new Pool({
      connectionString: url,
      ssl: postgresSsl({ ...config, databaseUrl: url }),
      max: 5, idleTimeoutMillis: 30000,
    });
    pool.on('error', (err) => console.error('[db] Postgres pool error:', err.message));
    return new Db('postgres', pool);
  }
  const file = dbPath ?? config.dbPath ?? 'data/bizassist.db';
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  return new Db('sqlite', new DatabaseSync(file));
}

async function logActivity(db, businessId, event, details = '') {
  await db.query('INSERT INTO activity_log (business_id, event, details, created_at) VALUES ($1,$2,$3,$4)',
    [businessId, event, String(details).slice(0, 500), now()]);
}

async function seedDemoData(db) {
  const existing = await db.one('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM businesses WHERE is_demo = 1');
  if (existing.n > 0) return;
  // Demo owner password is random and never disclosed: nobody can log in
  // as the demo owner, so demo businesses are read-only for visitors.
  const demoHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
  const owner = await db.one(
    `INSERT INTO owners (name, email, password_hash, is_demo, created_at)
     VALUES ($1,$2,$3,1,$4)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    ['BizAssist Demo', 'demo@bizassist.local', demoHash, now()]
  );
  for (const b of DEMO_BUSINESSES) {
    const biz = await db.one(
      `INSERT INTO businesses (owner_id, public_id, name, type, description, hours, location,
         contact, languages, policies, is_demo, widget_name, widget_greeting, widget_colour,
         created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,$12,$13,$14,$14) RETURNING id`,
      [owner.id, b.publicId, b.name, b.type, b.description, b.hours, b.location, b.contact,
       b.languages, b.policies, b.widgetName, b.widgetGreeting, b.widgetColour, now()]
    );
    for (const [name, price, description] of b.services) {
      await db.query('INSERT INTO services (business_id, name, price, description, created_at) VALUES ($1,$2,$3,$4,$5)',
        [biz.id, name, price, description, now()]);
    }
    for (const [title, body, keywords] of b.knowledge) {
      await db.query('INSERT INTO knowledge (business_id, title, body, keywords, source, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [biz.id, title, body, keywords, 'Demo knowledge', now()]);
    }
    await logActivity(db, biz.id, 'demo_seeded', `${b.name} demo business seeded`);
  }
}

module.exports = { createDb, Db, hashPassword, verifyPassword, hashToken, publicId, reference, logActivity, seedDemoData, now };
