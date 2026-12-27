'use strict';
/**
 * Knowledge Score: how completely an owner has taught the assistant.
 * Essentials gate readiness — a business stays in labelled preview until
 * profile, hours, location, contact, >=3 priced services, policies and
 * >=6 taught common answers exist.
 */
function knowledgeScore(business, services = [], knowledge = []) {
  const priced = services.filter((s) => Number(s.price) > 0).length;
  const taught = knowledge.filter((k) => !/demo/i.test(k.source || '')).length;
  const items = [
    { key: 'name', label: 'Business name', done: !!business.name, essential: true },
    { key: 'description', label: 'Business description', done: !!(business.description && business.description.length >= 20), essential: false },
    { key: 'hours', label: 'Opening hours', done: !!business.hours, essential: true },
    { key: 'location', label: 'Location / address', done: !!business.location, essential: true },
    { key: 'contact', label: 'Contact number', done: !!business.contact, essential: true },
    { key: 'languages', label: 'Languages', done: !!business.languages, essential: false },
    { key: 'services', label: 'At least 3 priced services/products', done: priced >= 3, essential: true, hint: `${priced}/3 priced services added` },
    { key: 'policies', label: 'Policies (booking / cancellation / refund)', done: !!(business.policies && business.policies.length >= 30), essential: true },
    { key: 'taught', label: 'At least 6 common questions taught', done: taught >= 6 || knowledge.length >= 6, essential: true, hint: `${knowledge.length} knowledge entries` },
    { key: 'knowledge12', label: '12+ knowledge entries for full coverage', done: knowledge.length >= 12, essential: false, hint: `${knowledge.length} knowledge entries` },
  ];
  const weights = { name: 5, description: 10, hours: 10, location: 10, contact: 10, languages: 5, services: 20, policies: 10, taught: 15, knowledge12: 5 };
  let score = 0;
  for (const item of items) if (item.done) score += weights[item.key] || 0;
  // Demo businesses ship with complete knowledge by construction.
  if (business.is_demo) score = 100;
  const missing = items.filter((i) => !i.done);
  const ready = items.filter((i) => i.essential).every((i) => i.done) || !!business.is_demo;
  return { score, ready, items, missing: missing.map((i) => ({ key: i.key, label: i.label, essential: i.essential, hint: i.hint || '' })) };
}
module.exports = { knowledgeScore };
