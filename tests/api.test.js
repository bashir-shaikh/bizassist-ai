'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createDb } = require('../src/db');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');

let server; let base; let db;
before(async () => {
  db = createDb({ dbPath: ':memory:' });
  await db.init({ seedDemo: true });
  const config = loadConfig({ env: 'test', seedDemo: true,
    rateLimits: { auth: { windowMs: 60000, max: 1000 }, chat: { windowMs: 60000, max: 1000 }, action: { windowMs: 60000, max: 1000 } } });
  server = createApp({ db, config }).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

function client() {
  let cookie = '';
  return async (path, options = {}) => {
    const res = await fetch(base + path, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, headers: res.headers };
  };
}
const anon = client();
let ownerA; let ownerB; let bizA;

test('health reports database, demo mode and version', async () => {
  const { status, data } = await anon('/api/health');
  assert.equal(status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.database, 'sqlite');
  assert.equal(data.demoMode, true);
  assert.ok(data.version);
});

test('demo businesses are seeded, labelled and complete', async () => {
  const { data } = await anon('/api/demo-businesses');
  assert.equal(data.businesses.length, 2);
  for (const b of data.businesses) {
    assert.equal(b.isDemo, true);
    assert.equal(b.knowledgeScore, 100);
    assert.equal(b.ready, true);
  }
});

test('greeting: hi gets a proper greeting on demo and is never queued', async () => {
  const { data } = await anon('/api/public/businesses/demo-spice-route-cafe/chat',
    { method: 'POST', body: { message: 'hi', visitorId: 'test-greet-1' } });
  assert.equal(data.kind, 'greeting');
  assert.match(data.answer, /Spice Route/);
  assert.equal(data.queued, false);
  assert.equal(data.source, '');
});

test('grounded Hinglish answers with source: café Wi-Fi and gym membership', async () => {
  const wifi = await anon('/api/public/businesses/demo-spice-route-cafe/chat',
    { method: 'POST', body: { message: 'Wi-Fi hai kya?', visitorId: 'test-wifi' } });
  assert.equal(wifi.data.kind, 'grounded');
  assert.match(wifi.data.answer, /Wi-Fi/i);
  assert.ok(wifi.data.source);
  const gym = await anon('/api/public/businesses/demo-fitzone-gym/chat',
    { method: 'POST', body: { message: 'Membership kitna hai?', visitorId: 'test-gym' } });
  assert.match(gym.data.answer, /1,499/);
});

test('tenant isolation: café cannot answer gym questions and vice versa', async () => {
  const cafe = await anon('/api/public/businesses/demo-spice-route-cafe/chat',
    { method: 'POST', body: { message: 'Personal training kitna hai?', visitorId: 'test-iso-1' } });
  assert.equal(cafe.data.kind, 'unknown');
  assert.doesNotMatch(cafe.data.answer, /5,999/);
  const gym = await anon('/api/public/businesses/demo-fitzone-gym/chat',
    { method: 'POST', body: { message: 'Masala dosa kitna hai?', visitorId: 'test-iso-2' } });
  assert.equal(gym.data.kind, 'unknown');
  assert.doesNotMatch(gym.data.answer, /₹149/);
});

test('unknown question is honest and queued for the owner', async () => {
  const { data } = await anon('/api/public/businesses/demo-spice-route-cafe/chat',
    { method: 'POST', body: { message: 'Do you have a swimming pool?', visitorId: 'test-unknown' } });
  assert.equal(data.kind, 'unknown');
  assert.equal(data.queued, true);
  assert.match(data.answer, /won't guess/i);
});

test('auth: register, login, wrong password, session cookie is httpOnly', async () => {
  ownerA = client(); ownerB = client();
  const reg = await ownerA('/api/auth/register', { method: 'POST',
    body: { name: 'Owner A', email: 'a@test.example', password: 'password-a1' } });
  assert.equal(reg.status, 201);
  assert.match(reg.headers.get('set-cookie') || '', /HttpOnly/i);
  const dup = await client()('/api/auth/register', { method: 'POST',
    body: { name: 'Again', email: 'a@test.example', password: 'password-a1' } });
  assert.equal(dup.status, 409);
  const bad = await client()('/api/auth/login', { method: 'POST',
    body: { email: 'a@test.example', password: 'wrong-password' } });
  assert.equal(bad.status, 401);
  const regB = await ownerB('/api/auth/register', { method: 'POST',
    body: { name: 'Owner B', email: 'b@test.example', password: 'password-b1' } });
  assert.equal(regB.status, 201);
  const me = await ownerA('/api/auth/me');
  assert.equal(me.data.owner.email, 'a@test.example');
});

test('business creation, Knowledge Score gate, greeting on incomplete business', async () => {
  const created = await ownerA('/api/businesses', { method: 'POST',
    body: { name: 'hhkc classes', type: 'coaching', useTemplate: false } });
  assert.equal(created.status, 201);
  bizA = created.data.business;
  assert.equal(bizA.ready, false);
  assert.ok(bizA.knowledgeScore < 100);
  assert.ok(bizA.missing.length > 0);
  // Exact reported bug: hi on incomplete-setup business must greet.
  const hi = await anon(`/api/public/businesses/${bizA.publicId}/chat`,
    { method: 'POST', body: { message: 'hi', visitorId: 'test-hhkc' } });
  assert.equal(hi.data.kind, 'greeting');
  assert.match(hi.data.answer, /hhkc classes/);
  assert.equal(hi.data.queued, false);
});

test('cross-owner isolation: owner B cannot read or edit owner A business', async () => {
  const read = await ownerB(`/api/businesses/${bizA.id}`);
  assert.equal(read.status, 404);
  const edit = await ownerB(`/api/businesses/${bizA.id}`, { method: 'PUT', body: { name: 'Hijacked' } });
  assert.equal(edit.status, 404);
  const dash = await ownerB(`/api/businesses/${bizA.id}/dashboard`);
  assert.equal(dash.status, 404);
  const list = await ownerB('/api/businesses');
  assert.equal(list.data.businesses.length, 0);
});

test('setup completion: profile, priced services, policies and teaching reach Ready', async () => {
  await ownerA(`/api/businesses/${bizA.id}`, { method: 'PUT', body: {
    name: 'hhkc classes', type: 'coaching',
    description: 'Spoken English and school coaching classes for students.',
    hours: 'Mon–Sat 8 AM–8 PM', location: 'FC Road, Pune', contact: '+91 90000 00000',
    languages: 'English, Hindi, Hinglish',
    policies: 'Free demo class before joining. Monthly fees are non-refundable after attendance.',
  } });
  for (const [name, price] of [['Spoken English', 1499], ['Class 10 Maths', 2499], ['Class 12 Physics', 3499]]) {
    const res = await ownerA(`/api/businesses/${bizA.id}/services`,
      { method: 'POST', body: { name, price, description: name + ' course' } });
    assert.equal(res.status, 201);
  }
  const bank = await ownerA(`/api/businesses/${bizA.id}/question-bank`);
  assert.equal(bank.data.questions.length, 18);
  const answers = bank.data.questions.slice(0, 6).map((item) => ({ question: item.question, answer: item.example }));
  const taught = await ownerA(`/api/businesses/${bizA.id}/teach`, { method: 'POST', body: { answers } });
  assert.equal(taught.data.saved, 6);
  assert.equal(taught.data.business.ready, true);
  assert.ok(taught.data.business.knowledgeScore >= 85);
});

test('learning loop: unknown queued, owner teaches, chat then answers', async () => {
  const q = 'Do you provide hostel facility for outstation students?';
  const before = await anon(`/api/public/businesses/${bizA.publicId}/chat`,
    { method: 'POST', body: { message: q, visitorId: 'test-learn' } });
  assert.equal(before.data.kind, 'unknown');
  const dash = await ownerA(`/api/businesses/${bizA.id}/dashboard`);
  const pending = dash.data.unanswered.find((u) => u.question === q && u.status === 'pending');
  assert.ok(pending, 'question should be in owner queue');
  const teach = await ownerA(`/api/businesses/${bizA.id}/unanswered/${pending.id}/teach`,
    { method: 'POST', body: { answer: 'We do not run a hostel, but we help students find nearby PG accommodation.' } });
  assert.equal(teach.status, 200);
  const after = await anon(`/api/public/businesses/${bizA.publicId}/chat`,
    { method: 'POST', body: { message: q, visitorId: 'test-learn' } });
  assert.equal(after.data.kind, 'grounded');
  assert.match(after.data.answer, /PG accommodation/);
});

test('actions: lead, booking, complaint and handoff create owner records', async () => {
  const lead = await anon('/api/public/businesses/demo-fitzone-gym/actions/lead',
    { method: 'POST', body: { name: 'Test Lead', phone: '+91 98765 00000', interest: 'Annual membership', visitorId: 'test-act' } });
  assert.equal(lead.status, 201);
  assert.match(lead.data.reference, /^LEAD-/);
  const booking = await anon('/api/public/businesses/demo-fitzone-gym/actions/booking',
    { method: 'POST', body: { name: 'Test Lead', phone: '+91 98765 00000', service: 'Free Trial Workout', preferredTime: 'Tomorrow 7 AM', visitorId: 'test-act' } });
  assert.match(booking.data.reference, /^BOOK-/);
  const complaint = await anon('/api/public/businesses/demo-spice-route-cafe/actions/complaint',
    { method: 'POST', body: { name: 'Test Lead', phone: '+91 98765 00000', details: 'Food was served cold.', visitorId: 'test-act-2' } });
  assert.match(complaint.data.reference, /^TICK-/);
  const badLead = await anon('/api/public/businesses/demo-fitzone-gym/actions/lead',
    { method: 'POST', body: { name: 'X', phone: 'abc' } });
  assert.equal(badLead.status, 400);
});

test('takeover loop: AI pauses, human reply visible, hand back restores AI', async () => {
  const vid = 'test-takeover';
  await anon(`/api/public/businesses/${bizA.publicId}/chat`,
    { method: 'POST', body: { message: 'hi', visitorId: vid } });
  const dash = await ownerA(`/api/businesses/${bizA.id}/dashboard`);
  const conv = dash.data.conversations.find((cv) => cv.visitor_id === vid);
  assert.ok(conv);
  const takeover = await ownerA(`/api/businesses/${bizA.id}/conversations/${conv.id}/takeover`, { method: 'POST', body: {} });
  assert.equal(takeover.data.mode, 'human');
  const duringHuman = await anon(`/api/public/businesses/${bizA.publicId}/chat`,
    { method: 'POST', body: { message: 'Fees kitni hai?', visitorId: vid } });
  assert.equal(duringHuman.data.mode, 'human');
  const reply = await ownerA(`/api/businesses/${bizA.id}/conversations/${conv.id}/reply`,
    { method: 'POST', body: { body: 'Hello, this is the hhkc classes team. Fees start at ₹1,499.' } });
  assert.equal(reply.status, 201);
  const messages = await anon(`/api/public/businesses/${bizA.publicId}/messages?visitorId=${vid}`);
  assert.ok(messages.data.messages.some((m) => m.sender === 'human' && /hhkc classes team/.test(m.body)));
  const handback = await ownerA(`/api/businesses/${bizA.id}/conversations/${conv.id}/handback`, { method: 'POST', body: {} });
  assert.equal(handback.data.mode, 'ai');
  const after = await anon(`/api/public/businesses/${bizA.publicId}/chat`,
    { method: 'POST', body: { message: 'hi', visitorId: vid } });
  assert.equal(after.data.kind, 'greeting');
});

function makePdf(lines) {
  const content = 'BT /F1 14 Tf 50 800 Td ' + lines.map((l, i) =>
    `${i ? '0 -22 Td ' : ''}(${l.replace(/([()\\])/g, '\\$1')}) Tj`).join(' ') + ' ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((obj, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

test('document import: txt preview/save and PDF extraction cited as source', async () => {
  const preview = await ownerA(`/api/businesses/${bizA.id}/import/preview`, { method: 'POST', body: {
    filename: 'fees.txt',
    text: 'Library facility: Students get free library access from 8 AM to 8 PM.\nStudy material: Printed notes are included in the fees.',
  } });
  assert.equal(preview.status, 200);
  assert.ok(preview.data.entries.length >= 2);
  const saved = await ownerA(`/api/businesses/${bizA.id}/import/save`, { method: 'POST',
    body: { filename: 'fees.txt', entries: preview.data.entries } });
  assert.equal(saved.status, 201);

  const pdf = makePdf([
    'Rooftop seating: Our rooftop classroom seats 30 students for weekend revision.',
    'Weekend revision: Free revision batches run every Sunday morning.',
  ]);
  const pdfPreview = await ownerA(`/api/businesses/${bizA.id}/import/preview`, { method: 'POST', body: {
    filename: 'brochure.pdf', contentBase64: pdf.toString('base64'),
  } });
  assert.equal(pdfPreview.status, 200, JSON.stringify(pdfPreview.data));
  assert.ok(pdfPreview.data.entries.some((e) => /rooftop/i.test(e.title + e.body)));
  const pdfSaved = await ownerA(`/api/businesses/${bizA.id}/import/save`, { method: 'POST',
    body: { filename: 'brochure.pdf', entries: pdfPreview.data.entries } });
  assert.equal(pdfSaved.status, 201);
  const answer = await anon(`/api/public/businesses/${bizA.publicId}/chat`,
    { method: 'POST', body: { message: 'Rooftop seating hai kya?', visitorId: 'test-pdf' } });
  assert.equal(answer.data.kind, 'grounded');
  assert.match(answer.data.source, /brochure\.pdf/);

  const badPdf = await ownerA(`/api/businesses/${bizA.id}/import/preview`, { method: 'POST', body: {
    filename: 'scan.pdf', contentBase64: Buffer.from('%PDF-1.4 scanned image only').toString('base64'),
  } });
  assert.equal(badPdf.status, 422);
  assert.match(badPdf.data.error, /scanned|No readable text/i);
});

test('evaluation runs real logic and reports rates', async () => {
  const { status, data } = await ownerA('/api/evaluation/run', { method: 'POST', body: {} });
  assert.equal(status, 200);
  assert.ok(data.total >= 42);
  assert.equal(data.passed, data.total);
  assert.equal(data.groundedRate, 1);
  assert.equal(data.honestyRate, 1);
  assert.equal(data.isolationRate, 1);
  assert.equal(data.conversationRate, 1);
  assert.match(data.note, /demo test set/i);
});

test('widget settings and dashboard records with status flow', async () => {
  const widget = await ownerA(`/api/businesses/${bizA.id}/widget`, { method: 'PUT',
    body: { name: 'hhkc Assistant', greeting: 'Hi! Ask about courses and fees.', colour: '#2563eb', position: 'left' } });
  assert.equal(widget.data.business.widget.colour, '#2563eb');
  const dash = await ownerA(`/api/businesses/${bizA.id}/dashboard`);
  assert.ok(dash.data.stats.conversations >= 1);
  assert.ok(Array.isArray(dash.data.activity));
  assert.ok(dash.data.activity.length >= 1);
});
