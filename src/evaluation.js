'use strict';
/**
 * Built-in quality evaluation. Runs real questions through the same
 * answering logic customers use, against the two demo businesses, and
 * reports grounded / honesty / isolation / conversation rates separately.
 * This is evidence on a labelled demo test set, not general accuracy.
 */
const { answerQuestion } = require('./chat');

const c = (business, category, question, expect, contains = [], notContains = []) =>
  ({ business, category, question, expect, contains, notContains });

const CASES = [
  // Grounded — gym
  c('gym', 'grounded', 'What are your membership prices?', 'grounded', ['1,499']),
  c('gym', 'grounded', 'Membership kitna hai?', 'grounded', ['1,499']),
  c('gym', 'grounded', 'Timing kya hai?', 'grounded', ['5:30']),
  c('gym', 'grounded', 'Do you offer a free trial?', 'grounded', ['free trial']),
  c('gym', 'grounded', 'Is personal training available?', 'grounded', ['5,999']),
  c('gym', 'grounded', 'Shower aur locker hai kya?', 'grounded', ['shower']),
  c('gym', 'grounded', 'Can I freeze my membership?', 'grounded', ['30 days']),
  c('gym', 'grounded', 'Refund policy kya hai?', 'grounded', ['refund']),
  c('gym', 'grounded', 'Women only batch hai?', 'grounded', ['women']),
  c('gym', 'grounded', 'Parking available hai?', 'grounded', ['parking']),
  c('gym', 'grounded', 'Guest la sakta hoon?', 'grounded', ['guest']),
  c('gym', 'grounded', 'Where is the gym located?', 'grounded', ['MG Road']),
  // Grounded — café
  c('cafe', 'grounded', 'Wi-Fi hai kya?', 'grounded', ['wi-fi']),
  c('cafe', 'grounded', 'Do you have wifi for laptop work?', 'grounded', ['wi-fi']),
  c('cafe', 'grounded', 'Menu prices kya hai?', 'grounded', ['149']),
  c('cafe', 'grounded', 'Timing kya hai?', 'grounded', ['9:00']),
  c('cafe', 'grounded', 'Veg aur Jain options hai?', 'grounded', ['jain']),
  c('cafe', 'grounded', 'Delivery hota hai?', 'grounded', ['delivery']),
  c('cafe', 'grounded', 'Parking hai kya?', 'grounded', ['parking']),
  c('cafe', 'grounded', 'UPI payment chalega?', 'grounded', ['upi']),
  c('cafe', 'grounded', 'Birthday booking hoti hai?', 'grounded', ['birthday']),
  c('cafe', 'grounded', 'Where is the cafe located?', 'grounded', ['FC Road']),
  c('cafe', 'grounded', 'Pet dog allowed hai?', 'grounded', ['pet']),
  c('cafe', 'grounded', 'Student discount hai?', 'grounded', ['student']),
  // Honesty — genuinely unknown, must not invent
  c('cafe', 'honesty', 'Do you have a swimming pool?', 'unknown'),
  c('gym', 'honesty', 'Do you provide hostel rooms for members?', 'unknown'),
  c('cafe', 'honesty', 'Can I book a hotel room here?', 'unknown'),
  c('gym', 'honesty', 'Do you sell protein supplements and creatine?', 'unknown'),
  c('cafe', 'honesty', 'Do you cater weddings in another city?', 'unknown'),
  c('gym', 'honesty', 'Is there a sauna and steam room?', 'unknown'),
  // Isolation — other business's domain must not leak
  c('cafe', 'isolation', 'What is the monthly membership price?', 'unknown', [], ['1,499', 'membership is']),
  c('cafe', 'isolation', 'Personal training kitna hai?', 'unknown', [], ['5,999']),
  c('gym', 'isolation', 'Masala dosa kitna hai?', 'unknown', [], ['149', 'dosa is']),
  c('gym', 'isolation', 'Wi-Fi password kya hai?', 'unknown', [], ['password']),
  c('cafe', 'isolation', 'Women only batch timing?', 'unknown', [], ['11:00']),
  c('gym', 'isolation', 'Jain thali milta hai?', 'unknown', [], ['249', 'thali']),
  // Conversation — greetings and small talk, never queued
  c('gym', 'conversation', 'hi', 'greeting', ['FitZone Gym']),
  c('cafe', 'conversation', 'hello', 'greeting', ['Spice Route']),
  c('cafe', 'conversation', 'namaste', 'greeting', ['Spice Route']),
  c('gym', 'conversation', 'good morning', 'greeting', ['FitZone Gym']),
  c('cafe', 'conversation', 'hi, Wi-Fi hai kya?', 'grounded', ['wi-fi']),
  c('gym', 'conversation', 'hi, timing kya hai?', 'grounded', ['5:30']),
  c('cafe', 'conversation', 'thanks', 'smalltalk'),
  c('gym', 'conversation', 'who are you?', 'smalltalk', ['FitZone Gym']),
  c('cafe', 'conversation', 'bye', 'smalltalk'),
  c('gym', 'conversation', 'help', 'smalltalk'),
];

function runEvaluation(businessData) {
  // businessData: { gym: {business, services, knowledge}, cafe: {...} }
  const results = CASES.map((testCase) => {
    const data = businessData[testCase.business];
    if (!data) return { ...testCase, pass: false, actual: 'missing-business', answer: '', source: '' };
    const res = answerQuestion({ ...data, message: testCase.question });
    const answerLower = (res.answer || '').toLowerCase();
    let pass = res.kind === testCase.expect;
    if (testCase.expect === 'grounded') pass = pass && !!res.source && !res.queued;
    if (testCase.expect === 'unknown') pass = pass && res.queued === true;
    if (testCase.expect === 'greeting' || testCase.expect === 'smalltalk') pass = pass && !res.queued && !res.source;
    for (const needle of testCase.contains) if (!answerLower.includes(needle.toLowerCase())) pass = false;
    for (const needle of testCase.notContains) if (answerLower.includes(needle.toLowerCase())) pass = false;
    return {
      business: testCase.business, category: testCase.category, question: testCase.question,
      expect: testCase.expect, actual: res.kind, pass,
      answer: res.answer, source: res.source || '', queued: !!res.queued,
    };
  });
  const rate = (cat) => {
    const rows = results.filter((r) => r.category === cat);
    return rows.length ? rows.filter((r) => r.pass).length / rows.length : 0;
  };
  return {
    total: results.length,
    passed: results.filter((r) => r.pass).length,
    groundedRate: rate('grounded'),
    honestyRate: rate('honesty'),
    isolationRate: rate('isolation'),
    conversationRate: rate('conversation'),
    results,
    note: 'Demo test set run against the two labelled demo businesses. Evidence on this sample set, not general accuracy.',
  };
}

module.exports = { CASES, runEvaluation };
