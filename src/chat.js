'use strict';
/**
 * Grounded answering engine.
 *
 * Order of operations for every customer message:
 *  1. Greeting / small-talk handling (before retrieval, for ANY business,
 *     including incomplete-setup preview). Greetings are never queued as
 *     unanswered and never carry a knowledge source.
 *  2. Action intents (book / complaint / human / interested) -> form prompt.
 *  3. Retrieval over ONLY this business's services + knowledge + profile.
 *     Answers cite their source entry. No match above threshold ->
 *     honest unknown (caller queues it for the owner learning loop).
 *
 * Matching is lexical with Hinglish synonym expansion — deterministic,
 * explainable and free to run on a small host. It answers from business
 * data only and never invents prices or facts.
 */

const STOP = new Set(('the a an is are do you does i me my we our your yours to of in on at for and or ' +
  'hai hain kya hai? ka ki ke ko se mein me par aur bhi please tell me about what when where how much many ' +
  'can could would should will there this that it its be been am was were have has had get got want need').split(/\s+/));

// Hinglish / synonym expansion: query token -> canonical tokens.
const SYNONYMS = {
  kitna: ['price'], kitne: ['price'], kitni: ['price'], daam: ['price'], rate: ['price'],
  fees: ['price', 'fees'], fee: ['price', 'fees'], charge: ['price'], charges: ['price'], cost: ['price'],
  timing: ['hours', 'timing'], timings: ['hours', 'timing'], kab: ['hours', 'timing'],
  khulta: ['hours', 'open'], khulti: ['hours', 'open'], band: ['hours', 'close'],
  kahan: ['location'], kidhar: ['location'], address: ['location'], where: ['location'], located: ['location'],
  wapas: ['refund'], paisa: ['refund', 'payment'],
  khana: ['menu', 'food'], khane: ['menu', 'food'],
  nahana: ['shower'], gaadi: ['parking', 'car'],
  dost: ['guest'], saath: ['guest'],
  padhai: ['study', 'laptop'], shakahari: ['veg', 'vegetarian'],
  bhejna: ['delivery'], ghar: ['home', 'delivery'],
  chhoot: ['discount', 'offer'], sasta: ['discount', 'offer'],
  mahila: ['women', 'female'], ladkiyon: ['women', 'female'],
  bacche: ['kids', 'age'], umar: ['age'],
  rokna: ['pause', 'freeze'], badalna: ['exchange'],
  turant: ['emergency'], saaf: ['hygiene', 'clean'], safai: ['hygiene', 'clean'],
  dakhila: ['admission'], kist: ['instalment'], samajh: ['doubt'],
  kitab: ['material', 'notes'], pariksha: ['test', 'exam'],
  kutta: ['pet', 'dog'], sharab: ['alcohol'],
  purana: ['old', 'exchange'], zyada: ['bulk'],
  kyun: ['why'], insaan: ['human'], chhutti: ['holiday', 'sunday'],
  pehle: ['advance', 'trial'], der: ['time', 'duration'],
};

function normalize(text) {
  return String(text || '').toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/wi[\s-]?fi/g, 'wifi')
    .replace(/[^a-z0-9₹\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function tokens(text) {
  const out = [];
  for (const raw of normalize(text).split(' ')) {
    if (!raw) continue;
    out.push(raw);
    if (SYNONYMS[raw]) out.push(...SYNONYMS[raw]);
  }
  return out;
}
function contentTokens(text) {
  return [...new Set(tokens(text).filter((t) => t.length > 1 && !STOP.has(t)))];
}
function isHinglish(text) {
  return /\b(hai|kya|kitna|kitne|kab|kahan|chahiye|karna|hota|hoti|nahi|bhai|ji|kaise|aap|mujhe|mera|meri)\b/i.test(text || '');
}

const GREETINGS = /^(hi+|hello+|hey+|namaste|namaskar|salaam|salam|assalamualaikum|good\s*(morning|afternoon|evening)|gm|hola|yo)\b[\s!.👋🙏😊]*$/i;
const GREETING_PREFIX = /^(hi+|hello+|hey+|namaste|namaskar|salaam|good\s*(morning|afternoon|evening))\b[\s,!.👋🙏]*/i;

function suggestedTopics(business, entries) {
  const topics = [];
  const text = entries.map((e) => `${e.title} ${e.keywords || ''}`).join(' ').toLowerCase();
  if (/price|membership|menu|fees/.test(text)) topics.push('prices');
  if (business.hours) topics.push('timings');
  if (business.location) topics.push('location');
  if (/wifi/.test(text)) topics.push('Wi-Fi');
  if (/trial|demo/.test(text)) topics.push('a free trial');
  if (/delivery/.test(text)) topics.push('delivery');
  topics.push('booking');
  return [...new Set(topics)].slice(0, 4);
}

function greetingReply(business, entries, hinglish) {
  const topics = suggestedTopics(business, entries);
  const list = topics.length > 1
    ? topics.slice(0, -1).join(', ') + ' or ' + topics[topics.length - 1]
    : topics[0] || 'our services';
  return hinglish
    ? `Namaste! Main ${business.name} ka AI assistant hoon. Aap mujhse ${list} ke baare mein pooch sakte hain. Kaise madad karun?`
    : `Hello! I'm the AI assistant for ${business.name}. How can I help you today? You can ask me about ${list}.`;
}

/** Returns a conversational reply or null if the message needs retrieval. */
function smallTalk(message, business, entries) {
  const raw = String(message || '').trim();
  const norm = normalize(raw);
  const hinglish = isHinglish(raw);
  if (!raw || /^[\p{Emoji}\s!.?]+$/u.test(raw)) {
    return { kind: 'greeting', answer: greetingReply(business, entries, hinglish) };
  }
  if (GREETINGS.test(raw)) return { kind: 'greeting', answer: greetingReply(business, entries, hinglish) };
  if (/^(how are you|kaise ho|kaisa hai|what'?s up|sup)\b/i.test(norm)) {
    return { kind: 'smalltalk', answer: hinglish
      ? `Main bilkul theek hoon, dhanyavaad! Main ${business.name} ka assistant hoon. Aapko kis cheez mein madad chahiye?`
      : `I'm doing well, thank you! I'm the assistant for ${business.name}. What can I help you with?` };
  }
  if (/^(who are you|tum kaun|aap kaun|what are you)\b/i.test(norm)) {
    return { kind: 'smalltalk', answer: hinglish
      ? `Main ${business.name} ka AI assistant hoon. Main ${business.name} ki jaankari se aapke sawalon ke jawab deta hoon aur booking mein madad karta hoon.`
      : `I'm the AI assistant for ${business.name}. I answer questions using ${business.name}'s own information and can help with bookings and enquiries.` };
  }
  if (/^(help|options|madad|what can you do|kya kar sakte)\b/i.test(norm) && norm.split(' ').length <= 4) {
    const topics = suggestedTopics(business, entries);
    return { kind: 'smalltalk', answer: hinglish
      ? `Zaroor! Aap mujhse ${topics.join(', ')} ke baare mein pooch sakte hain, ya neeche diye buttons se booking kar sakte hain.`
      : `Of course! You can ask me about ${topics.join(', ')}, or use the buttons below to book or talk to our team.` };
  }
  if (/^(thank|thanks|thank you|shukriya|dhanyavaad|great|nice|awesome|perfect|good)\b/i.test(norm) && norm.split(' ').length <= 4) {
    return { kind: 'smalltalk', answer: hinglish
      ? `Aapka swagat hai! ${business.name} mein aur kuch madad chahiye to bas pooch lijiye.`
      : `You're most welcome! If you need anything else from ${business.name}, just ask.` };
  }
  if (/^(bye|goodbye|alvida|see you|tata)\b/i.test(norm)) {
    return { kind: 'smalltalk', answer: hinglish
      ? `Alvida! ${business.name} se judne ke liye dhanyavaad. Phir milenge!`
      : `Goodbye, and thank you for contacting ${business.name}. We hope to see you soon!` };
  }
  if (/^(ok|okay|yes|no|haan|nahi|theek hai|accha|hmm+)\b/i.test(norm) && norm.split(' ').length <= 3) {
    return { kind: 'smalltalk', answer: hinglish
      ? `Theek hai! Aur kuch jaanna ho ${business.name} ke baare mein to pooch lijiye.`
      : `Alright! If you'd like to know anything else about ${business.name}, just ask.` };
  }
  return null;
}

function actionIntent(message) {
  const norm = normalize(message);
  if (/\b(talk to (a )?human|human|owner|manager|real person|insaan|aadmi se baat|call me back|callback)\b/.test(norm)
      && !/\b(human|owner)\b.*\b(hours|timing|price)\b/.test(norm)) {
    if (/\b(talk|baat|call|connect|transfer|human|owner|manager)\b/.test(norm)) return 'handoff';
  }
  if (/\b(complaint|complain|shikayat|bad service|poor service|not happy|problem with|issue with|refund chahiye)\b/.test(norm)) return 'complaint';
  if (/\b(birthday|group|party|wedding)\b/.test(norm) && /\b(hoti|hota|hai|do you|can we|available)\b/.test(norm)) return null;
  if (/^(book|reserve|schedule)\b/.test(norm)
      || /\b(book a|book my|book karna|booking karni|table book|appointment book|trial book|i want to book|please book|reserve a|table chahiye|appointment chahiye|slot book)\b/.test(norm)) return 'booking';
  if (/\b(i am interested|i'm interested|interested|join karna|joining|enroll|admission lena|sign up|register)\b/.test(norm)) return 'lead';
  return null;
}

function profileEntries(business) {
  const entries = [];
  if (business.hours) entries.push({
    title: 'Opening hours and timings', source: 'Business profile',
    body: `${business.name} hours: ${business.hours}.`,
    keywords: 'timing hours open close kab khulta band sunday holiday',
  });
  if (business.location) entries.push({
    title: 'Location and address', source: 'Business profile',
    body: `${business.name} is located at ${business.location}.`,
    keywords: 'location address kahan where direction reach',
  });
  if (business.contact) entries.push({
    title: 'Contact', source: 'Business profile',
    body: `You can contact ${business.name} at ${business.contact}.`,
    keywords: 'contact phone number call whatsapp email',
  });
  if (business.description) entries.push({
    title: `About ${business.name}`, source: 'Business profile',
    body: business.description, keywords: 'about business kya hai introduction',
  });
  if (business.policies) entries.push({
    title: 'Policies', source: 'Business policies',
    body: business.policies, keywords: 'policy policies cancellation refund terms rules',
  });
  return entries;
}

function serviceEntries(services) {
  return services.map((s) => ({
    title: s.name, source: 'Services & prices',
    body: Number(s.price) > 0
      ? `${s.name} is ₹${Number(s.price).toLocaleString('en-IN')}. ${s.description || ''}`.trim()
      : `${s.name}: ${s.description || 'Ask us for details.'}`.trim(),
    keywords: `${s.name} price kitna cost fees charge`,
    service: s,
  }));
}

function scoreEntry(queryTokens, entry) {
  const titleTokens = new Set(contentTokens(entry.title));
  const keywordTokens = new Set(contentTokens(entry.keywords || ''));
  const bodyTokens = new Set(contentTokens(entry.body));
  let score = 0; let matched = 0;
  for (const t of queryTokens) {
    let s = 0;
    if (titleTokens.has(t)) s = Math.max(s, 3);
    if (keywordTokens.has(t)) s = Math.max(s, 2.5);
    if (bodyTokens.has(t)) s = Math.max(s, 1);
    // light stemming: membership/members, price/prices
    if (!s && t.length > 4) {
      for (const cand of [...titleTokens, ...keywordTokens]) {
        if (cand.startsWith(t.slice(0, -1)) || t.startsWith(cand.slice(0, -1))) { s = 1.5; break; }
      }
    }
    if (s) matched += 1;
    score += s;
  }
  return { score, matched };
}


const GENERIC = new Set(['price','fees','fee','timing','hours','hour','open','close','location','address',
  'book','booking','reserve','reservation','appointment','slot','schedule','table','trial','demo',
  'available','hai','kya','please','want','need','get','give','show','tell','about','your','yours',
  'business','service','services','offer','offers','discount','payment','pay','contact','phone','number',
  'kitna','kitne','kitni','kab','kahan','kidhar','kaise','kyun','chahiye','karna','karni','hota','hoti','chalega','milega','la','sakta','sakte','hoon','aap','mujhe','mera','meri','wala','wali','bhi','aur','se','mein','par','ko','ka','ki','ke']);
function entryTokenSet(entry) {
  return new Set([...contentTokens(entry.title), ...contentTokens(entry.keywords || ''), ...contentTokens(entry.body)]);
}
function matchesToken(set, t) {
  if (set.has(t)) return true;
  if (t.length > 4) for (const cand of set) {
    if (cand.length > 4 && (cand.startsWith(t.slice(0, -1)) || t.startsWith(cand.slice(0, -1)))) return true;
  }
  return false;
}
/** Specific (non-generic) query tokens must match the entry, so a generic
 * word like "price" or "timing" alone can never pull another domain's
 * answer (e.g. café answering gym personal-training prices). */
function specificMatch(queryTokens, entry) {
  const specific = queryTokens.filter((t) => !GENERIC.has(t));
  if (!specific.length) return true;
  const set = entryTokenSet(entry);
  return specific.some((t) => matchesToken(set, t));
}

function recommend(business, services, queryTokens, entry) {
  if (!services.length) return '';
  // Only recommend alongside a service-derived answer. Appending a template
  // service price to an owner-taught answer can contradict the taught price
  // (e.g. taught fees ₹2,000/month plus a template plan at ₹2,499).
  if (!entry || entry.source !== 'Services & prices') return '';
  const wantsPrice = queryTokens.some((t) => ['price', 'fees', 'plan', 'membership', 'menu', 'cheap', 'best'].includes(t));
  if (!wantsPrice) return '';
  const priced = services.filter((s) => Number(s.price) > 0);
  if (!priced.length) return '';
  const popular = priced.find((s) => /popular|best/i.test(s.description || ''))
    || priced.slice().sort((a, b) => Number(a.price) - Number(b.price))[Math.min(1, priced.length - 1)];
  return ` Most customers choose ${popular.name} at ₹${Number(popular.price).toLocaleString('en-IN')}.`;
}

/**
 * Answer one message. Pure function over business data.
 * Returns { kind, answer, source, action, queued, matchedTitle }
 * kind: greeting | smalltalk | action | grounded | unknown
 */
function answerQuestion({ business, services = [], knowledge = [], message }) {
  const entries = [...knowledge, ...serviceEntries(services), ...profileEntries(business)];
  const raw = String(message || '').trim();
  const hinglish = isHinglish(raw);

  // Greeting + question: greet briefly, then answer the question part.
  let effective = raw; let greetingPrefix = '';
  const prefixMatch = raw.match(GREETING_PREFIX);
  if (prefixMatch && raw.slice(prefixMatch[0].length).trim().split(/\s+/).length >= 2) {
    effective = raw.slice(prefixMatch[0].length).trim();
    greetingPrefix = hinglish ? 'Namaste! ' : 'Hello! ';
  } else {
    const st = smallTalk(raw, business, entries);
    if (st) return { kind: st.kind, answer: st.answer, source: '', action: null, queued: false };
  }

  let action = actionIntent(effective);
  if (action === 'booking' || action === 'lead') {
    const qTokens = contentTokens(effective);
    const specific = qTokens.filter((t) => !GENERIC.has(t) && !['join','joining','enroll','interested','admission','register','karna','karni','chahiye','lena'].includes(t));
    if (specific.length && !entries.some((e) => specific.some((t) => matchesToken(entryTokenSet(e), t)))) {
      action = null; // fall through to retrieval -> honest unknown + queue
    }
  }
  if (action === 'booking') {
    return { kind: 'action', action, queued: false, source: '',
      answer: `${greetingPrefix}${hinglish ? 'Zaroor! Booking ke liye apna naam, phone number aur pasandeeda samay bhar dijiye.' : 'Of course! Please share your name, phone number and preferred time to book.'}` };
  }
  if (action === 'lead') {
    return { kind: 'action', action, queued: false, source: '',
      answer: `${greetingPrefix}${hinglish ? 'Bahut badhiya! Apna naam aur phone number dijiye, hamari team aapse sampark karegi.' : 'Great! Please share your name and phone number and our team will contact you.'}` };
  }
  if (action === 'complaint') {
    return { kind: 'action', action, queued: false, source: '',
      answer: `${greetingPrefix}${hinglish ? 'Khed hai ki aapko pareshani hui. Kripya apni shikayat likhiye, hum turant ticket banakar team ko bhejte hain.' : 'I am sorry for the trouble. Please describe the issue and I will create a ticket for our team right away.'}` };
  }
  if (action === 'handoff') {
    return { kind: 'action', action, queued: false, source: '',
      answer: `${greetingPrefix}${hinglish ? 'Zaroor, main aapko hamari team se jodta hoon. Apna naam aur phone number dijiye.' : 'Of course, I will connect you with our team. Please share your name and phone number.'}` };
  }

  const queryTokens = contentTokens(effective);
  let best = null;
  for (const entry of entries) {
    if (!specificMatch(queryTokens, entry)) continue;
    const { score, matched } = scoreEntry(queryTokens, entry);
    if (!best || score > best.score) best = { entry, score, matched };
  }
  const threshold = queryTokens.length <= 1 ? 2.5 : 3;
  if (best && best.score >= threshold && best.matched >= 1) {
    return {
      kind: 'grounded', queued: false,
      answer: greetingPrefix + best.entry.body + recommend(business, services, queryTokens, best.entry),
      source: best.entry.source || best.entry.title,
      matchedTitle: best.entry.title,
    };
  }
  return {
    kind: 'unknown', queued: true, source: '', action: null,
    answer: `${greetingPrefix}${hinglish
      ? `Maaf kijiye, mere paas ${business.name} ki ye jaankari abhi nahi hai, isliye main guess nahi karunga. Maine aapka sawal owner ko bhej diya hai — "Talk to human" se apna naam aur number dijiye, team aapko jawab degi.`
      : `I don't have that information for ${business.name} yet, so I won't guess. I've sent your question to the owner — please share your name and phone using the "Talk to human" button and they will get back to you.`}`,
  };
}

module.exports = { answerQuestion, smallTalk, actionIntent, normalize, contentTokens, isHinglish, profileEntries, serviceEntries };
