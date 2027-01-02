'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { answerQuestion } = require('../src/chat');
const { knowledgeScore } = require('../src/knowledge-score');
const { extractPdfText, textToEntries } = require('../src/pdf');
const { TEMPLATES, TYPE_KEYS } = require('../src/templates');
const { loadConfig } = require('../src/config');

const business = { name: 'Test Classes', type: 'coaching', hours: '9 AM–9 PM', location: 'Pune', contact: '+91 1', description: 'Coaching classes for students.', policies: 'Free demo class. Monthly fees non-refundable after attendance.' };
const services = [{ name: 'Spoken English', price: 1499, description: 'Daily speaking practice.' }];
const knowledge = [{ title: 'Wi-Fi', body: 'Free Wi-Fi is available for students.', keywords: 'wifi internet', source: 'Owner knowledge' }];

test('greetings and small talk never queue, for any business', () => {
  for (const msg of ['hi', 'Hello!', 'namaste', 'good morning', 'thanks', 'bye', 'who are you?', 'help', '👋']) {
    const res = answerQuestion({ business, services, knowledge, message: msg });
    assert.ok(['greeting', 'smalltalk'].includes(res.kind), msg + ' -> ' + res.kind);
    assert.equal(res.queued, false, msg);
    assert.equal(res.source, '', msg);
  }
  const hi = answerQuestion({ business, services, knowledge, message: 'hi' });
  assert.match(hi.answer, /Test Classes/);
});

test('greeting plus question greets and answers with source', () => {
  const res = answerQuestion({ business, services, knowledge, message: 'hi, Wi-Fi hai kya?' });
  assert.equal(res.kind, 'grounded');
  assert.match(res.answer, /Hello|Namaste/);
  assert.match(res.answer, /Wi-Fi/);
  assert.ok(res.source);
});

test('action intents prompt forms; booking questions stay knowledge questions', () => {
  assert.equal(answerQuestion({ business, services, knowledge, message: 'Book a free trial' }).action, 'booking');
  assert.equal(answerQuestion({ business, services, knowledge, message: 'I want to talk to a human' }).action, 'handoff');
  const hotel = answerQuestion({ business, services, knowledge, message: 'Can I book a hotel room here?' });
  assert.equal(hotel.kind, 'unknown');
  assert.equal(hotel.queued, true);
});

test('every template has an 18-question bank with examples and keywords', () => {
  for (const key of TYPE_KEYS) {
    assert.equal(TEMPLATES[key].questions.length, 18, key);
    for (const item of TEMPLATES[key].questions) {
      assert.ok(item.question && item.example && item.keywords, key);
    }
  }
});

test('knowledge score gates readiness on essentials', () => {
  const empty = knowledgeScore({ name: 'X', type: 'other' }, [], []);
  assert.equal(empty.ready, false);
  assert.ok(empty.missing.some((m) => m.essential));
  const full = knowledgeScore(
    { ...business, languages: 'English' },
    [{ name: 'A', price: 1 }, { name: 'B', price: 2 }, { name: 'C', price: 3 }],
    Array.from({ length: 12 }, (_, i) => ({ title: 'Q' + i, body: 'A', source: 'Owner knowledge' }))
  );
  assert.equal(full.ready, true);
  assert.equal(full.score, 100);
});

test('pdf extractor rejects non-PDF and textless PDFs clearly', () => {
  assert.throws(() => extractPdfText(Buffer.from('not a pdf')), /does not look like a PDF/);
  assert.throws(() => extractPdfText(Buffer.from('%PDF-1.4 image only')), /No readable text/);
});

test('text import splits Q&A and labelled lines into entries', () => {
  const entries = textToEntries('Wi-Fi: Free for customers\nParking: Outside the gate\nQ: Delivery hai? A: Yes, within 5 km.', 'Document: x.txt');
  assert.ok(entries.length >= 3);
  assert.ok(entries.every((e) => e.source === 'Document: x.txt'));
});

test('production config: demo off by default, no placeholder support email', () => {
  const prod = loadConfig({ env: 'production' });
  // Env in the test runner may set these; only assert defaults when unset.
  if (!process.env.SEED_DEMO) assert.equal(prod.seedDemo, false);
  if (!process.env.SUPPORT_EMAIL) assert.equal(prod.supportEmail, '');
  const dev = loadConfig({ env: 'development' });
  if (!process.env.SEED_DEMO) assert.equal(dev.seedDemo, true);
});

test('taught fees answer is not contradicted by a template service price', () => {
  const res = answerQuestion({
    business,
    services: [{ name: 'Class 10 Maths + Science (monthly)', price: 2499, description: 'Board-focused batches with weekly tests.' }],
    knowledge: [{ title: 'Fees', body: 'Fees are ₹2,000 per month for Class 9 and Class 10 Maths and Science. Admission fee is ₹500.', keywords: 'fees price kitna monthly', source: 'Teach your assistant' }],
    message: 'Fees kitni hai?',
  });
  assert.equal(res.kind, 'grounded');
  assert.match(res.answer, /₹2,000/);
  assert.doesNotMatch(res.answer, /2,499/);
  assert.doesNotMatch(res.answer, /Most customers choose/);
});
