'use strict';
/**
 * Dependency-light PDF text extraction for text-based PDFs (menus, price
 * lists, FAQ sheets). Parses content streams, inflates FlateDecode with
 * zlib, and extracts Tj / TJ / ' / " text-showing operations including
 * literal and hex strings. Scanned/image PDFs contain no text layer and
 * produce a clear error instead of garbage. No external dependency, so
 * it is safe on a 512MB free host; input size is bounded by the caller.
 */
const zlib = require('zlib');

function unescapePdfString(s) {
  return s.replace(/\\(n|r|t|b|f|\(|\)|\\)/g, (_m, c) =>
    ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' }[c]))
    .replace(/\\(\d{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\\r?\n/g, '');
}
function decodeHex(hex) {
  const clean = hex.replace(/\s+/g, '');
  const bytes = [];
  for (let i = 0; i + 1 < clean.length; i += 2) bytes.push(parseInt(clean.substr(i, 2), 16));
  // UTF-16BE with BOM, common in generated PDFs.
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return out;
  }
  return Buffer.from(bytes).toString('latin1');
}

function extractFromContentStream(content) {
  const parts = [];
  // Literal strings: (text) Tj | (text) ' | (text) "
  const literal = /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")/g;
  let m;
  while ((m = literal.exec(content)) !== null) {
    const inner = m[0].slice(1, m[0].lastIndexOf(')'));
    parts.push(unescapePdfString(inner));
  }
  // Hex strings: <48656C6C6F> Tj
  const hex = /<([0-9A-Fa-f\s]+)>\s*(?:Tj|'|")/g;
  while ((m = hex.exec(content)) !== null) parts.push(decodeHex(m[1]));
  // TJ arrays: [(Hel) 20 (lo) -80 ( world)] TJ — join fragments, big
  // negative adjustments usually mark word gaps.
  const tjArray = /\[((?:\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|-?\d+(?:\.\d+)?|\s)+)\]\s*TJ/g;
  while ((m = tjArray.exec(content)) !== null) {
    let text = '';
    const frag = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|-?\d+(?:\.\d+)?/g;
    let f;
    while ((f = frag.exec(m[1])) !== null) {
      const tok = f[0];
      if (tok.startsWith('(')) text += unescapePdfString(tok.slice(1, -1));
      else if (tok.startsWith('<')) text += decodeHex(tok.slice(1, -1));
      else if (Number(tok) < -120) text += ' ';
    }
    if (text.trim()) parts.push(text);
  }
  return parts;
}

function extractPdfText(buffer) {
  if (!buffer || buffer.length < 5 || buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new Error('This file does not look like a PDF. Please upload a text-based PDF, a .txt file, or paste the text.');
  }
  const latin = buffer.toString('latin1');
  const texts = [];
  let searchFrom = 0;
  while (true) {
    const streamIdx = latin.indexOf('stream', searchFrom);
    if (streamIdx === -1) break;
    let start = streamIdx + 'stream'.length;
    if (latin[start] === '\r') start += 1;
    if (latin[start] === '\n') start += 1;
    const endIdx = latin.indexOf('endstream', start);
    if (endIdx === -1) break;
    const raw = buffer.subarray(start, endIdx);
    const dict = latin.slice(Math.max(0, streamIdx - 400), streamIdx);
    let content = null;
    if (/FlateDecode/.test(dict)) {
      try { content = zlib.inflateSync(raw).toString('latin1'); }
      catch { try { content = zlib.inflateRawSync(raw).toString('latin1'); } catch { content = null; } }
    } else if (!/DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode/.test(dict)) {
      content = raw.toString('latin1');
    }
    if (content && /(Tj|TJ|BT)/.test(content)) texts.push(...extractFromContentStream(content));
    searchFrom = endIdx + 'endstream'.length;
  }
  const cleaned = texts.map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const joined = cleaned.join('\n').trim();
  if (joined.replace(/[^a-zA-Z0-9]/g, '').length < 20) {
    throw new Error('No readable text was found in this PDF. It may be a scanned image PDF. Please upload a text-based PDF, a .txt file, or paste the text instead.');
  }
  return joined;
}

/** Split imported text into reviewable knowledge entries. */
function textToEntries(text, sourceName) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const entries = [];
  let current = null;
  const flush = () => { if (current && current.body.trim()) entries.push(current); current = null; };
  for (const line of lines) {
    const qa = line.match(/^(?:q[:.)]\s*)?(.{3,90}\?)\s*(?:a[:.)]\s*)?(.*)$/i);
    const pair = line.match(/^(.{2,60}?)\s*:\s+(.{2,})$/) || line.match(/^([^–—-]{2,60})\s*[–—-]\s+(.{2,})$/);
    if (qa && qa[2]) { flush(); entries.push({ title: qa[1].trim(), body: qa[2].trim(), keywords: '', source: sourceName }); }
    else if (pair && !/^\d+$/.test(pair[1].trim())) { flush(); entries.push({ title: pair[1].trim(), body: pair[2].trim(), keywords: '', source: sourceName }); }
    else if (line.length <= 70 && !/[.!?]$/.test(line) && line.split(' ').length <= 8) {
      flush(); current = { title: line, body: '', keywords: '', source: sourceName };
    } else if (current) { current.body = (current.body + ' ' + line).trim(); }
    else { current = { title: line.slice(0, 60), body: line, keywords: '', source: sourceName }; }
  }
  flush();
  return entries.filter((e) => e.title && e.body).slice(0, 100);
}

module.exports = { extractPdfText, textToEntries };
