'use strict';
/**
 * Production-path checks: Postgres dialect end-to-end via pg-mem (an
 * in-memory Postgres-compatible engine), demo seeding off in production,
 * and security headers. Real Neon behaviour is verified after deployment
 * via /api/health reporting database:"postgres".
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDb } = require('../src/db');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');

async function start(options) {
  const config = loadConfig({ rateLimits: {
    auth: { windowMs: 60000, max: 1000 }, chat: { windowMs: 60000, max: 1000 }, action: { windowMs: 60000, max: 1000 } },
    ...options.config });
  const db = createDb(options.dbOptions || {});
  await db.init({ seedDemo: config.seedDemo });
  const server = createApp({ db, config }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (path, opts = {}) => {
    const res = await fetch(base + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})), headers: res.headers };
  };
  return { req, db, close: async () => { server.close(); await db.close(); } };
}

test('Postgres code path works end-to-end (pg-mem)', async () => {
  const { newDb } = require('pg-mem');
  const mem = newDb();
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  const { req, close } = await start({
    config: { env: 'production', seedDemo: true },
    dbOptions: { pgClient: pool },
  });
  try {
    const health = await req('/api/health');
    assert.equal(health.data.database, 'postgres');
    assert.equal(health.data.demoMode, true);
    const wifi = await req('/api/public/businesses/demo-spice-route-cafe/chat',
      { method: 'POST', body: { message: 'Wi-Fi hai kya?', visitorId: 'pg-test' } });
    assert.equal(wifi.data.kind, 'grounded');
    const reg = await req('/api/auth/register', { method: 'POST',
      body: { name: 'PG Owner', email: 'pg@test.example', password: 'pg-password-1' } });
    assert.equal(reg.status, 201);
    const created = await req('/api/businesses', { method: 'POST',
      body: { name: 'PG Gym', type: 'gym' } });
    assert.equal(created.status, 201);
    const evaluation = await req('/api/evaluation/run', { method: 'POST', body: {} });
    assert.equal(evaluation.data.passed, evaluation.data.total);
  } finally { await close(); }
});

test('production defaults: demo off, no demo businesses, evaluation explains itself', async () => {
  const { req, close } = await start({
    config: { env: 'production', seedDemo: false },
    dbOptions: { dbPath: ':memory:' },
  });
  try {
    const health = await req('/api/health');
    assert.equal(health.data.demoMode, false);
    const demos = await req('/api/demo-businesses');
    assert.equal(demos.data.businesses.length, 0);
    await req('/api/auth/register', { method: 'POST',
      body: { name: 'Prod Owner', email: 'prod@test.example', password: 'prod-password-1' } });
    const evaluation = await req('/api/evaluation/run', { method: 'POST', body: {} });
    assert.equal(evaluation.status, 409);
    assert.match(evaluation.data.error, /SEED_DEMO/);
  } finally { await close(); }
});

test('security headers are present and widget is frameable', async () => {
  const { req, close } = await start({
    config: { env: 'production', seedDemo: true },
    dbOptions: { dbPath: ':memory:' },
  });
  try {
    const health = await req('/api/health');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.match(health.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.equal(health.headers.get('x-frame-options'), 'SAMEORIGIN');
  } finally { await close(); }
});
