'use strict';
const crypto = require('crypto');
const express = require('express');
const path = require('path');
const { hashPassword, verifyPassword, hashToken, publicId, reference, logActivity, now } = require('./db');
const { TEMPLATES, TYPE_KEYS } = require('./templates');
const { answerQuestion } = require('./chat');
const { knowledgeScore } = require('./knowledge-score');
const { extractPdfText, textToEntries } = require('./pdf');
const { runEvaluation } = require('./evaluation');
const { rateLimit } = require('./rate-limit');

const VERSION = require('../package.json').version;

function str(v, max = 500) { return String(v ?? '').trim().slice(0, max); }
function isEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); }
function isPhone(v) { return /^[+\d][\d\s-]{6,17}$/.test(v); }
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function publicBusiness(b, score) {
  return {
    id: b.id, publicId: b.public_id, name: b.name, type: b.type,
    typeLabel: (TEMPLATES[b.type] || TEMPLATES.other).label,
    description: b.description, hours: b.hours, location: b.location,
    contact: b.contact, languages: b.languages, policies: b.policies,
    isDemo: !!b.is_demo,
    widget: { name: b.widget_name || `${b.name} Assistant`, greeting: b.widget_greeting || '', colour: b.widget_colour || '#6d28d9', position: b.widget_position || 'right' },
    knowledgeScore: score ? score.score : undefined,
    ready: score ? score.ready : undefined,
    missing: score ? score.missing : undefined,
    checklist: score ? score.items : undefined,
    createdAt: b.created_at,
  };
}

function createApp({ db, config }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    if (req.path === '/widget.html' || req.path === '/widget.js') {
      // The embeddable widget must be frameable by business websites.
      res.set('Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors *");
    } else {
      res.set({
        'X-Frame-Options': 'SAMEORIGIN',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'self'; form-action 'self'",
      });
    }
    if (config.isProduction) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  });

  const authLimiter = rateLimit(config.rateLimits.auth);
  const chatLimiter = rateLimit(config.rateLimits.chat);
  const actionLimiter = rateLimit(config.rateLimits.action);

  async function sessionOwner(req) {
    const token = parseCookies(req).bizassist_session;
    if (!token) return null;
    const row = await db.one(
      `SELECT o.id, o.name, o.email, o.is_demo FROM auth_sessions s
       JOIN owners o ON o.id = s.owner_id
       WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [hashToken(token), now()]
    );
    return row || null;
  }
  async function requireOwner(req, res, next) {
    const owner = await sessionOwner(req);
    if (!owner) return res.status(401).json({ error: 'Please log in to continue.' });
    req.owner = owner;
    return next();
  }
  function setSessionCookie(res, token) {
    const maxAge = config.sessionTtlDays * 24 * 60 * 60;
    res.set('Set-Cookie',
      `bizassist_session=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${config.isProduction ? '; Secure' : ''}`);
  }
  async function createSession(res, ownerId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + config.sessionTtlDays * 864e5).toISOString();
    await db.query('INSERT INTO auth_sessions (token_hash, owner_id, created_at, expires_at) VALUES ($1,$2,$3,$4)',
      [hashToken(token), ownerId, now(), expires]);
    setSessionCookie(res, token);
  }

  async function businessData(business) {
    const services = await db.all('SELECT * FROM services WHERE business_id = $1 ORDER BY id', [business.id]);
    const knowledge = await db.all('SELECT * FROM knowledge WHERE business_id = $1 ORDER BY id', [business.id]);
    return { business, services, knowledge };
  }
  async function scoredBusiness(business) {
    const { services, knowledge } = await businessData(business);
    return { ...publicBusiness(business, knowledgeScore(business, services, knowledge)), services, knowledge };
  }
  /** Load a business the signed-in owner owns. Demo/other owners' rows 404. */
  async function ownedBusiness(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) { res.status(404).json({ error: 'Business not found.' }); return null; }
    const business = await db.one('SELECT * FROM businesses WHERE id = $1 AND owner_id = $2', [id, req.owner.id]);
    if (!business) { res.status(404).json({ error: 'Business not found.' }); return null; }
    return business;
  }
  async function publicBusinessById(publicIdValue) {
    return db.one('SELECT * FROM businesses WHERE public_id = $1', [str(publicIdValue, 80)]);
  }

  // ---------- Health & config ----------
  app.get('/api/health', async (_req, res) => {
    let database = db.type;
    try { await db.one('SELECT 1 AS ok'); } catch { database = 'unavailable'; }
    res.json({ ok: database !== 'unavailable', service: 'bizassist-ai', version: VERSION, database, demoMode: !!config.seedDemo, time: now() });
  });
  app.get('/api/config', (_req, res) => {
    res.json({ version: VERSION, demoMode: !!config.seedDemo, supportEmail: config.supportEmail || null, appUrl: config.appUrl || null });
  });
  app.get('/api/templates', (_req, res) => {
    res.json({ templates: TYPE_KEYS.map((key) => ({ key, label: TEMPLATES[key].label, services: TEMPLATES[key].services, questions: TEMPLATES[key].questions })) });
  });

  // ---------- Auth ----------
  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const name = str(req.body.name, 80);
    const email = str(req.body.email, 160).toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
    if (!isEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    const existing = await db.one('SELECT id FROM owners WHERE email = $1', [email]);
    if (existing) return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
    const owner = await db.one(
      'INSERT INTO owners (name, email, password_hash, is_demo, created_at) VALUES ($1,$2,$3,0,$4) RETURNING id, name, email',
      [name, email, await hashPassword(password), now()]
    );
    await createSession(res, owner.id);
    return res.status(201).json({ owner });
  });
  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const email = str(req.body.email, 160).toLowerCase();
    const password = String(req.body.password || '');
    const owner = await db.one('SELECT * FROM owners WHERE email = $1', [email]);
    if (!owner || owner.is_demo || !(await verifyPassword(password, owner.password_hash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    await createSession(res, owner.id);
    return res.json({ owner: { id: owner.id, name: owner.name, email: owner.email } });
  });
  app.post('/api/auth/logout', async (req, res) => {
    const token = parseCookies(req).bizassist_session;
    if (token) await db.query('DELETE FROM auth_sessions WHERE token_hash = $1', [hashToken(token)]);
    res.set('Set-Cookie', 'bizassist_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
    res.json({ ok: true });
  });
  app.get('/api/auth/me', async (req, res) => {
    const owner = await sessionOwner(req);
    res.json({ owner: owner ? { id: owner.id, name: owner.name, email: owner.email } : null });
  });

  // ---------- Public demo + business profile ----------
  app.get('/api/demo-businesses', async (_req, res) => {
    const rows = await db.all('SELECT * FROM businesses WHERE is_demo = 1 ORDER BY id');
    const out = [];
    for (const b of rows) out.push(await scoredBusiness(b));
    res.json({ businesses: out });
  });
  app.get('/api/public/businesses/:publicId', async (req, res) => {
    const business = await publicBusinessById(req.params.publicId);
    if (!business) return res.status(404).json({ error: 'Business not found.' });
    const data = await scoredBusiness(business);
    // Public view: profile, services and readiness only — no owner data.
    return res.json({ business: { ...data, knowledge: undefined, checklist: undefined, missing: undefined } });
  });

  // ---------- Customer chat ----------
  async function getConversation(business, visitorId) {
    let conv = await db.one('SELECT * FROM conversations WHERE business_id = $1 AND visitor_id = $2', [business.id, visitorId]);
    if (!conv) {
      conv = await db.one(
        'INSERT INTO conversations (business_id, visitor_id, mode, created_at, updated_at) VALUES ($1,$2,$3,$4,$4) RETURNING *',
        [business.id, visitorId, 'ai', now()]);
    }
    return conv;
  }
  async function storeMessage(conv, businessId, sender, body, source = '', kind = 'chat') {
    return db.one(
      'INSERT INTO messages (conversation_id, business_id, sender, body, source, kind, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [conv.id, businessId, sender, body, source, kind, now()]);
  }

  app.post('/api/public/businesses/:publicId/chat', chatLimiter, async (req, res) => {
    const business = await publicBusinessById(req.params.publicId);
    if (!business) return res.status(404).json({ error: 'Business not found.' });
    const message = str(req.body.message, 1000);
    const visitorId = str(req.body.visitorId, 80) || 'visitor-' + crypto.randomBytes(6).toString('hex');
    if (!message) return res.status(400).json({ error: 'Please type a message.' });
    const conv = await getConversation(business, visitorId);
    await storeMessage(conv, business.id, 'customer', message);
    await db.query('UPDATE conversations SET updated_at = $1 WHERE id = $2', [now(), conv.id]);

    if (conv.mode === 'human') {
      return res.json({ mode: 'human', kind: 'human', queued: false, visitorId,
        answer: 'You are connected with our team. A team member will reply here shortly.' });
    }
    const { services, knowledge } = await businessData(business);
    const result = answerQuestion({ business, services, knowledge, message });
    await storeMessage(conv, business.id, 'assistant', result.answer, result.source || '', result.kind);
    if (result.queued) {
      const existing = await db.one(
        "SELECT id FROM unanswered WHERE business_id = $1 AND lower(question) = lower($2) AND status = 'pending'",
        [business.id, message]);
      if (!existing) {
        await db.query('INSERT INTO unanswered (business_id, question, status, created_at) VALUES ($1,$2,$3,$4)',
          [business.id, message, 'pending', now()]);
        await logActivity(db, business.id, 'unanswered_question', message);
      }
    }
    const score = knowledgeScore(business, services, knowledge);
    return res.json({ ...result, mode: 'ai', visitorId, ready: score.ready, knowledgeScore: score.score });
  });

  app.get('/api/public/businesses/:publicId/messages', async (req, res) => {
    const business = await publicBusinessById(req.params.publicId);
    if (!business) return res.status(404).json({ error: 'Business not found.' });
    const visitorId = str(req.query.visitorId, 80);
    if (!visitorId) return res.json({ messages: [], mode: 'ai' });
    const conv = await db.one('SELECT * FROM conversations WHERE business_id = $1 AND visitor_id = $2', [business.id, visitorId]);
    if (!conv) return res.json({ messages: [], mode: 'ai' });
    const messages = await db.all('SELECT id, sender, body, source, kind, created_at FROM messages WHERE conversation_id = $1 ORDER BY id', [conv.id]);
    return res.json({ messages, mode: conv.mode });
  });

  // ---------- Customer actions: lead / booking / ticket / handoff ----------
  function validateContact(body) {
    const name = str(body.name, 80); const phone = str(body.phone, 24);
    if (name.length < 2) return { error: 'Please enter your name.' };
    if (!isPhone(phone)) return { error: 'Please enter a valid phone number.' };
    return { name, phone };
  }
  app.post('/api/public/businesses/:publicId/actions/:kind', actionLimiter, async (req, res) => {
    const business = await publicBusinessById(req.params.publicId);
    if (!business) return res.status(404).json({ error: 'Business not found.' });
    const kind = req.params.kind;
    const visitorId = str(req.body.visitorId, 80) || 'visitor-' + crypto.randomBytes(6).toString('hex');
    const conv = await getConversation(business, visitorId);

    if (kind === 'lead') {
      const v = validateContact(req.body); if (v.error) return res.status(400).json(v);
      const ref = reference('LEAD');
      const lead = await db.one(
        'INSERT INTO leads (business_id, reference, name, phone, interest, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [business.id, ref, v.name, v.phone, str(req.body.interest, 200), 'new', now()]);
      await logActivity(db, business.id, 'lead_created', `${ref} ${v.name}`);
      await storeMessage(conv, business.id, 'system', `Lead captured. Reference ${ref}. Our team will contact you soon.`, '', 'action');
      return res.status(201).json({ reference: ref, lead, visitorId });
    }
    if (kind === 'booking') {
      const v = validateContact(req.body); if (v.error) return res.status(400).json(v);
      const ref = reference('BOOK');
      const booking = await db.one(
        `INSERT INTO bookings (business_id, reference, name, phone, service, preferred_time, notes, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [business.id, ref, v.name, v.phone, str(req.body.service, 120), str(req.body.preferredTime, 80),
         str(req.body.notes, 300), 'requested', now()]);
      await logActivity(db, business.id, 'booking_created', `${ref} ${booking.service || 'booking'} for ${v.name}`);
      await storeMessage(conv, business.id, 'system', `Booking requested. Reference ${ref}. We will confirm shortly.`, '', 'action');
      return res.status(201).json({ reference: ref, booking, visitorId });
    }
    if (kind === 'complaint' || kind === 'handoff') {
      const details = str(req.body.details, 1000);
      if (kind === 'complaint' && details.length < 5) return res.status(400).json({ error: 'Please describe the issue.' });
      const name = str(req.body.name, 80); const phone = str(req.body.phone, 24);
      if (phone && !isPhone(phone)) return res.status(400).json({ error: 'Please enter a valid phone number.' });
      const ref = reference(kind === 'handoff' ? 'HAND' : 'TICK');
      const ticket = await db.one(
        'INSERT INTO tickets (business_id, reference, name, phone, kind, details, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [business.id, ref, name, phone, kind, details || 'Customer asked to talk to a human.', 'open', now()]);
      if (kind === 'handoff') {
        await db.query("UPDATE conversations SET mode = 'human', updated_at = $1 WHERE id = $2", [now(), conv.id]);
      }
      await logActivity(db, business.id, kind === 'handoff' ? 'handoff_requested' : 'ticket_created', `${ref} ${details.slice(0, 120)}`);
      await storeMessage(conv, business.id, 'system',
        kind === 'handoff' ? `Connected to our team. Reference ${ref}.` : `Complaint ticket created. Reference ${ref}. Our team will follow up.`, '', 'action');
      return res.status(201).json({ reference: ref, ticket, visitorId, mode: kind === 'handoff' ? 'human' : conv.mode });
    }
    return res.status(404).json({ error: 'Unknown action.' });
  });

  // ---------- Owner: businesses ----------
  app.get('/api/businesses', requireOwner, async (req, res) => {
    const rows = await db.all('SELECT * FROM businesses WHERE owner_id = $1 ORDER BY id', [req.owner.id]);
    const out = [];
    for (const b of rows) out.push(await scoredBusiness(b));
    res.json({ businesses: out });
  });
  app.post('/api/businesses', requireOwner, async (req, res) => {
    const name = str(req.body.name, 100);
    const type = TYPE_KEYS.includes(req.body.type) ? req.body.type : 'other';
    if (name.length < 2) return res.status(400).json({ error: 'Please enter the business name.' });
    const template = TEMPLATES[type];
    const business = await db.one(
      `INSERT INTO businesses (owner_id, public_id, name, type, description, hours, location, contact,
         languages, policies, is_demo, widget_name, widget_greeting, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12,$13,$13) RETURNING *`,
      [req.owner.id, publicId(), name, type, str(req.body.description, 600), str(req.body.hours, 160),
       str(req.body.location, 200), str(req.body.contact, 80),
       str(req.body.languages, 120) || 'English, Hindi, Hinglish',
       str(req.body.policies, 1000) || template.policies,
       `${name} Assistant`, `Hi! Ask me about ${name} — prices, timings or booking.`, now()]);
    if (req.body.useTemplate !== false) {
      for (const [sName, price, description] of template.services) {
        await db.query('INSERT INTO services (business_id, name, price, description, created_at) VALUES ($1,$2,$3,$4,$5)',
          [business.id, sName, price, description, now()]);
      }
    }
    await logActivity(db, business.id, 'business_created', `${name} (${type})`);
    return res.status(201).json({ business: await scoredBusiness(business) });
  });
  app.get('/api/businesses/:id', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    res.json({ business: await scoredBusiness(business) });
  });
  app.put('/api/businesses/:id', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const fields = {
      name: str(req.body.name ?? business.name, 100),
      type: TYPE_KEYS.includes(req.body.type) ? req.body.type : business.type,
      description: str(req.body.description ?? business.description, 600),
      hours: str(req.body.hours ?? business.hours, 160),
      location: str(req.body.location ?? business.location, 200),
      contact: str(req.body.contact ?? business.contact, 80),
      languages: str(req.body.languages ?? business.languages, 120),
      policies: str(req.body.policies ?? business.policies, 1000),
    };
    if (fields.name.length < 2) return res.status(400).json({ error: 'Please enter the business name.' });
    const updated = await db.one(
      `UPDATE businesses SET name=$1, type=$2, description=$3, hours=$4, location=$5, contact=$6,
         languages=$7, policies=$8, updated_at=$9 WHERE id=$10 AND owner_id=$11 RETURNING *`,
      [fields.name, fields.type, fields.description, fields.hours, fields.location, fields.contact,
       fields.languages, fields.policies, now(), business.id, req.owner.id]);
    await logActivity(db, business.id, 'profile_updated', fields.name);
    res.json({ business: await scoredBusiness(updated) });
  });
  app.delete('/api/businesses/:id', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    await db.query('DELETE FROM businesses WHERE id = $1 AND owner_id = $2', [business.id, req.owner.id]);
    res.json({ ok: true });
  });

  // Widget settings
  app.put('/api/businesses/:id/widget', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const colour = /^#[0-9a-fA-F]{6}$/.test(req.body.colour || '') ? req.body.colour : business.widget_colour;
    const position = req.body.position === 'left' ? 'left' : 'right';
    const updated = await db.one(
      `UPDATE businesses SET widget_name=$1, widget_greeting=$2, widget_colour=$3, widget_position=$4, updated_at=$5
       WHERE id=$6 AND owner_id=$7 RETURNING *`,
      [str(req.body.name, 80) || business.widget_name, str(req.body.greeting, 200), colour, position,
       now(), business.id, req.owner.id]);
    await logActivity(db, business.id, 'widget_updated', '');
    res.json({ business: await scoredBusiness(updated) });
  });

  // ---------- Owner: services & knowledge ----------
  app.post('/api/businesses/:id/services', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const name = str(req.body.name, 120);
    const price = Number(req.body.price);
    if (name.length < 2) return res.status(400).json({ error: 'Please enter the service name.' });
    if (!Number.isFinite(price) || price < 0 || price > 10000000) return res.status(400).json({ error: 'Please enter a valid price.' });
    const service = await db.one(
      'INSERT INTO services (business_id, name, price, description, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [business.id, name, price, str(req.body.description, 400), now()]);
    await logActivity(db, business.id, 'service_added', name);
    res.status(201).json({ service });
  });
  app.put('/api/businesses/:id/services/:serviceId', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const price = Number(req.body.price);
    if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: 'Please enter a valid price.' });
    const service = await db.one(
      'UPDATE services SET name=$1, price=$2, description=$3 WHERE id=$4 AND business_id=$5 RETURNING *',
      [str(req.body.name, 120), price, str(req.body.description, 400), Number(req.params.serviceId), business.id]);
    if (!service) return res.status(404).json({ error: 'Service not found.' });
    res.json({ service });
  });
  app.delete('/api/businesses/:id/services/:serviceId', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    await db.query('DELETE FROM services WHERE id = $1 AND business_id = $2', [Number(req.params.serviceId), business.id]);
    res.json({ ok: true });
  });

  app.post('/api/businesses/:id/knowledge', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const title = str(req.body.title, 160); const body = str(req.body.body, 2000);
    if (title.length < 3 || body.length < 3) return res.status(400).json({ error: 'Please enter a title and an answer.' });
    const entry = await db.one(
      'INSERT INTO knowledge (business_id, title, body, keywords, source, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [business.id, title, body, str(req.body.keywords, 300), str(req.body.source, 120) || 'Owner knowledge', now()]);
    await logActivity(db, business.id, 'knowledge_added', title);
    res.status(201).json({ entry });
  });
  app.put('/api/businesses/:id/knowledge/:entryId', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const entry = await db.one(
      'UPDATE knowledge SET title=$1, body=$2, keywords=$3 WHERE id=$4 AND business_id=$5 RETURNING *',
      [str(req.body.title, 160), str(req.body.body, 2000), str(req.body.keywords, 300), Number(req.params.entryId), business.id]);
    if (!entry) return res.status(404).json({ error: 'Knowledge entry not found.' });
    res.json({ entry });
  });
  app.delete('/api/businesses/:id/knowledge/:entryId', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    await db.query('DELETE FROM knowledge WHERE id = $1 AND business_id = $2', [Number(req.params.entryId), business.id]);
    res.json({ ok: true });
  });

  // Teach-your-assistant question bank
  app.get('/api/businesses/:id/question-bank', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const template = TEMPLATES[business.type] || TEMPLATES.other;
    const knowledge = await db.all('SELECT title FROM knowledge WHERE business_id = $1', [business.id]);
    const taughtTitles = new Set(knowledge.map((k) => k.title.toLowerCase()));
    res.json({ questions: template.questions.map((item) => ({ ...item, taught: taughtTitles.has(item.question.toLowerCase()) })) });
  });
  app.post('/api/businesses/:id/teach', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const answers = Array.isArray(req.body.answers) ? req.body.answers.slice(0, 30) : [];
    const template = TEMPLATES[business.type] || TEMPLATES.other;
    let saved = 0;
    for (const item of answers) {
      const question = str(item.question, 200); const answer = str(item.answer, 2000);
      if (!question || !answer) continue;
      const bankItem = template.questions.find((x) => x.question === question);
      const existing = await db.one('SELECT id FROM knowledge WHERE business_id = $1 AND lower(title) = lower($2)', [business.id, question]);
      if (existing) {
        await db.query('UPDATE knowledge SET body = $1, keywords = $2 WHERE id = $3',
          [answer, bankItem ? bankItem.keywords : str(item.keywords, 300), existing.id]);
      } else {
        await db.query('INSERT INTO knowledge (business_id, title, body, keywords, source, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
          [business.id, question, answer, bankItem ? bankItem.keywords : str(item.keywords, 300), 'Teach your assistant', now()]);
      }
      saved += 1;
    }
    if (saved) await logActivity(db, business.id, 'knowledge_taught', `${saved} answers taught`);
    res.json({ saved, business: await scoredBusiness(business) });
  });

  // ---------- Document import: paste / .txt / PDF with review ----------
  app.post('/api/businesses/:id/import/preview', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const filename = str(req.body.filename, 160) || 'pasted-text.txt';
    let text = str(req.body.text, 200000);
    if (req.body.contentBase64) {
      const buffer = Buffer.from(String(req.body.contentBase64), 'base64');
      if (buffer.length > config.maxUploadBytes) {
        return res.status(413).json({ error: `File is too large. Maximum size is ${Math.round(config.maxUploadBytes / 1024 / 1024)} MB.` });
      }
      try {
        text = /\.pdf$/i.test(filename) ? extractPdfText(buffer) : buffer.toString('utf8');
      } catch (err) {
        return res.status(422).json({ error: err.message });
      }
    }
    if (!text || text.trim().length < 10) return res.status(400).json({ error: 'No readable text found. Paste text or upload a .txt / text-based PDF file.' });
    const entries = textToEntries(text, `Document: ${filename}`);
    if (!entries.length) return res.status(422).json({ error: 'Could not split this document into knowledge entries. Try one fact per line, like "Wi-Fi: Free for customers".' });
    res.json({ filename, entries });
  });
  app.post('/api/businesses/:id/import/save', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const filename = str(req.body.filename, 160) || 'document';
    const entries = Array.isArray(req.body.entries) ? req.body.entries.slice(0, 100) : [];
    let saved = 0;
    for (const item of entries) {
      const title = str(item.title, 160); const body = str(item.body, 2000);
      if (!title || !body) continue;
      await db.query('INSERT INTO knowledge (business_id, title, body, keywords, source, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [business.id, title, body, str(item.keywords, 300), `Document: ${filename}`, now()]);
      saved += 1;
    }
    if (!saved) return res.status(400).json({ error: 'No entries to save.' });
    await db.query('INSERT INTO documents (business_id, filename, entry_count, created_at) VALUES ($1,$2,$3,$4)',
      [business.id, filename, saved, now()]);
    await logActivity(db, business.id, 'document_imported', `${filename}: ${saved} entries`);
    res.status(201).json({ saved, business: await scoredBusiness(business) });
  });

  // ---------- Owner: dashboard, inbox, records ----------
  app.get('/api/businesses/:id/dashboard', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const [services, knowledge, conversations, messages, leads, bookings, tickets, unanswered, activity] = await Promise.all([
      db.all('SELECT * FROM services WHERE business_id = $1 ORDER BY id', [business.id]),
      db.all('SELECT * FROM knowledge WHERE business_id = $1 ORDER BY id', [business.id]),
      db.all('SELECT * FROM conversations WHERE business_id = $1 ORDER BY updated_at DESC', [business.id]),
      db.all('SELECT * FROM messages WHERE business_id = $1 ORDER BY id DESC LIMIT 500', [business.id]),
      db.all('SELECT * FROM leads WHERE business_id = $1 ORDER BY id DESC', [business.id]),
      db.all('SELECT * FROM bookings WHERE business_id = $1 ORDER BY id DESC', [business.id]),
      db.all('SELECT * FROM tickets WHERE business_id = $1 ORDER BY id DESC', [business.id]),
      db.all('SELECT * FROM unanswered WHERE business_id = $1 ORDER BY id DESC', [business.id]),
      db.all('SELECT * FROM activity_log WHERE business_id = $1 ORDER BY id DESC LIMIT 50', [business.id]),
    ]);
    const assistant = messages.filter((m) => m.sender === 'assistant');
    const autoAnswered = assistant.filter((m) => m.kind === 'grounded').length;
    const unknown = assistant.filter((m) => m.kind === 'unknown').length;
    const customerMsgs = messages.filter((m) => m.sender === 'customer');
    const questionCounts = {};
    for (const m of customerMsgs) {
      const key = m.body.toLowerCase().trim();
      if (key.length < 4 || /^(hi+|hello|hey|namaste|thanks|bye|ok)$/.test(key)) continue;
      questionCounts[key] = (questionCounts[key] || 0) + 1;
    }
    const topQuestions = Object.entries(questionCounts)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([question, count]) => ({ question, count }));
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
      days.push({ day, conversations: conversations.filter((cv) => (cv.created_at || '').slice(0, 10) === day).length,
        messages: messages.filter((m) => (m.created_at || '').slice(0, 10) === day).length });
    }
    const score = knowledgeScore(business, services, knowledge);
    res.json({
      business: publicBusiness(business, score), services, knowledge,
      stats: {
        conversations: conversations.length, messages: messages.length,
        autoAnswered, unknown,
        autoAnswerRate: autoAnswered + unknown ? autoAnswered / (autoAnswered + unknown) : 0,
        leads: leads.length, bookings: bookings.length,
        openTickets: tickets.filter((t) => t.status === 'open').length,
        pendingUnanswered: unanswered.filter((u) => u.status === 'pending').length,
        leadConversion: conversations.length ? leads.length / conversations.length : 0,
      },
      insights: { topQuestions, missingKnowledge: unanswered.filter((u) => u.status === 'pending').map((u) => u.question).slice(0, 5), last7Days: days },
      leads: leads.map((lead) => ({ ...lead, followUpDraft:
        `Hi ${lead.name}, thank you for your interest in ${business.name}${lead.interest ? ` (${lead.interest})` : ''}. Would you like to book a visit or shall I share more details?` })),
      bookings, tickets, unanswered, activity,
      conversations: conversations.map((cv) => ({ ...cv,
        lastMessage: (messages.find((m) => m.conversation_id === cv.id) || {}).body || '' })),
    });
  });

  const STATUS_FLOW = {
    leads: ['new', 'contacted', 'converted', 'lost'],
    bookings: ['requested', 'confirmed', 'completed', 'cancelled'],
    tickets: ['open', 'in_progress', 'resolved', 'closed'],
  };
  app.put('/api/businesses/:id/records/:table/:recordId', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const table = req.params.table;
    if (!STATUS_FLOW[table]) return res.status(404).json({ error: 'Unknown record type.' });
    const status = str(req.body.status, 40);
    if (status && !STATUS_FLOW[table].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
    let record;
    if (table === 'leads' && req.body.followUpDue !== undefined) {
      record = await db.one('UPDATE leads SET status = $1, follow_up_due = $2 WHERE id = $3 AND business_id = $4 RETURNING *',
        [status || 'new', str(req.body.followUpDue, 40), Number(req.params.recordId), business.id]);
    } else {
      record = await db.one(`UPDATE ${table} SET status = $1 WHERE id = $2 AND business_id = $3 RETURNING *`,
        [status, Number(req.params.recordId), business.id]);
    }
    if (!record) return res.status(404).json({ error: 'Record not found.' });
    await logActivity(db, business.id, `${table.slice(0, -1)}_status`, `${record.reference} -> ${record.status}`);
    res.json({ record });
  });

  // Unanswered learning loop
  app.post('/api/businesses/:id/unanswered/:entryId/teach', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const answer = str(req.body.answer, 2000);
    if (answer.length < 3) return res.status(400).json({ error: 'Please write the answer.' });
    const entry = await db.one('SELECT * FROM unanswered WHERE id = $1 AND business_id = $2',
      [Number(req.params.entryId), business.id]);
    if (!entry) return res.status(404).json({ error: 'Question not found.' });
    await db.query('INSERT INTO knowledge (business_id, title, body, keywords, source, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [business.id, entry.question, answer, str(req.body.keywords, 300), 'Taught from unanswered question', now()]);
    await db.query("UPDATE unanswered SET status = 'answered', answer = $1, answered_at = $2 WHERE id = $3",
      [answer, now(), entry.id]);
    await logActivity(db, business.id, 'unanswered_taught', entry.question);
    res.json({ ok: true, business: await scoredBusiness(business) });
  });

  // Inbox: conversations, takeover, human reply, hand back
  app.get('/api/businesses/:id/conversations/:conversationId/messages', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const conv = await db.one('SELECT * FROM conversations WHERE id = $1 AND business_id = $2',
      [Number(req.params.conversationId), business.id]);
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    const messages = await db.all('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY id', [conv.id]);
    res.json({ conversation: conv, messages });
  });
  app.post('/api/businesses/:id/conversations/:conversationId/:action', requireOwner, async (req, res) => {
    const business = await ownedBusiness(req, res); if (!business) return;
    const conv = await db.one('SELECT * FROM conversations WHERE id = $1 AND business_id = $2',
      [Number(req.params.conversationId), business.id]);
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    const action = req.params.action;
    if (action === 'takeover') {
      await db.query("UPDATE conversations SET mode = 'human', updated_at = $1 WHERE id = $2", [now(), conv.id]);
      await storeMessage(conv, business.id, 'system', 'A team member has joined the conversation.', '', 'action');
      await logActivity(db, business.id, 'takeover', `Conversation ${conv.id}`);
      return res.json({ mode: 'human' });
    }
    if (action === 'handback') {
      await db.query("UPDATE conversations SET mode = 'ai', updated_at = $1 WHERE id = $2", [now(), conv.id]);
      await storeMessage(conv, business.id, 'system', 'The AI assistant is back and ready to help.', '', 'action');
      await logActivity(db, business.id, 'handback', `Conversation ${conv.id}`);
      return res.json({ mode: 'ai' });
    }
    if (action === 'reply') {
      const body = str(req.body.body, 1000);
      if (!body) return res.status(400).json({ error: 'Please write a reply.' });
      if (conv.mode !== 'human') {
        await db.query("UPDATE conversations SET mode = 'human', updated_at = $1 WHERE id = $2", [now(), conv.id]);
      }
      const message = await storeMessage(conv, business.id, 'human', body, '', 'human');
      await logActivity(db, business.id, 'human_reply', body.slice(0, 120));
      return res.status(201).json({ message, mode: 'human' });
    }
    return res.status(404).json({ error: 'Unknown action.' });
  });

  // ---------- Quality evaluation ----------
  app.post('/api/evaluation/run', requireOwner, async (req, res) => {
    const gym = await db.one("SELECT * FROM businesses WHERE public_id = 'demo-fitzone-gym'");
    const cafe = await db.one("SELECT * FROM businesses WHERE public_id = 'demo-spice-route-cafe'");
    if (!gym || !cafe) {
      return res.status(409).json({ error: 'Demo businesses are not seeded on this server (SEED_DEMO is off), so the built-in evaluation cannot run.' });
    }
    const [gymData, cafeData] = await Promise.all([businessData(gym), businessData(cafe)]);
    const evaluation = runEvaluation({ gym: gymData, cafe: cafeData });
    const run = await db.one(
      `INSERT INTO evaluation_runs (owner_id, total, passed, grounded_rate, honesty_rate, isolation_rate, conversation_rate, results, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, created_at`,
      [req.owner.id, evaluation.total, evaluation.passed, evaluation.groundedRate, evaluation.honestyRate,
       evaluation.isolationRate, evaluation.conversationRate, JSON.stringify(evaluation.results), now()]);
    res.json({ runId: run.id, createdAt: run.created_at, ...evaluation });
  });
  app.get('/api/evaluation/runs', requireOwner, async (req, res) => {
    const runs = await db.all(
      'SELECT id, total, passed, grounded_rate, honesty_rate, isolation_rate, conversation_rate, created_at FROM evaluation_runs WHERE owner_id = $1 ORDER BY id DESC LIMIT 20',
      [req.owner.id]);
    res.json({ runs });
  });

  // ---------- Static frontend + widget ----------
  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir, { index: 'index.html', maxAge: config.isProduction ? '1h' : 0 }));
  app.get('/widget.js', (_req, res) => {
    res.type('application/javascript').send(`(function(){
  var s=document.currentScript; if(!s) return;
  var id=s.getAttribute('data-business'); if(!id) return;
  var origin=new URL(s.src).origin;
  var btn=document.createElement('button');
  btn.textContent='💬 Chat with us';
  btn.setAttribute('aria-label','Open chat');
  btn.style.cssText='position:fixed;bottom:20px;right:20px;z-index:99999;background:#6d28d9;color:#fff;border:0;border-radius:999px;padding:14px 20px;font:600 15px system-ui;box-shadow:0 8px 30px rgba(0,0,0,.25);cursor:pointer';
  var frame=document.createElement('iframe');
  frame.src=origin+'/widget.html?business='+encodeURIComponent(id);
  frame.title='Business chat assistant';
  frame.style.cssText='position:fixed;bottom:84px;right:20px;z-index:99999;width:min(380px,calc(100vw - 32px));height:min(560px,calc(100vh - 120px));border:0;border-radius:20px;box-shadow:0 16px 50px rgba(0,0,0,.3);display:none;background:#fff';
  btn.onclick=function(){frame.style.display=frame.style.display==='none'?'block':'none';};
  document.body.appendChild(btn); document.body.appendChild(frame);
})();`);
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
    return res.sendFile(path.join(publicDir, 'index.html'));
  });
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error('[app] error:', err.message);
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}

module.exports = { createApp, VERSION };
