'use strict';
// Two ways a copy is marked:
//  - option order: each centre sees the options of a question in a different order
//    (survives retyping and photos, because it is visible content)
//  - hidden code: the centre number as zero-width characters (lost if the text is retyped)
const crypto = require('crypto');

const ZW = ['\u200B', '\u200C']; // bit 0 / bit 1
const FRAME = '\u2060';          // marks the start of an encoded centre code
const CODE_BITS = 16;
const LETTERS = 'ABCD';

const wordSet = (s) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean));
function similarity(a, b) {
  const A = wordSet(a), B = wordSet(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

const bigrams = (s) => { const t = s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); const o = []; for (let i = 0; i < t.length - 1; i++) o.push(t.slice(i, i + 2)); return o; };
function dice(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.length || !B.length) return 0;
  const pool = [...B]; let hit = 0;
  for (const g of A) { const i = pool.indexOf(g); if (i >= 0) { hit++; pool.splice(i, 1); } }
  return (2 * hit) / (A.length + B.length);
}
const fuzzy = (a, b) => Math.max(similarity(a, b), dice(a, b));

// lenient: for OCR text. Accepts a missing Q, 'A.' instead of 'A)', and so on.
function parsePaper(text, lenient = false) {
  const header = [];
  const questions = [];
  let cur = null;
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    const q = line.match(lenient ? /^\s*Q?\s*(\d+)\s*[.):\-]\s*(.+)$/i : /^\s*Q(\d+)[.)]\s*(.+)$/i);
    const o = line.match(lenient ? /^\s*\(?([A-D])\s*[).:\-]?\s+(.+)$/i : /^\s*\(?([A-D])[).]\s*(.+)$/i);
    const optOk = o && cur && (!lenient || o[1].toUpperCase() === LETTERS[cur.options.length]);
    if (q && !(lenient && optOk)) { cur = { n: Number(q[1]), stem: q[2].trim(), options: [] }; questions.push(cur); }
    else if (optOk) cur.options.push(o[2].trim());
    else if (!cur) header.push(line);
    else if (line.trim() && cur.options.length === 0) cur.stem += ' ' + line.trim();
  }
  return { header: header.join('\n').trim(), questions };
}

const isShuffleable = (q) =>
  q.options.length >= 3 && q.options.length <= 4 &&
  !q.options.some((o) => /\b(above|none of these|both|all of)\b/i.test(o));

function randomPerm(n) {
  for (;;) {
    const p = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [p[i], p[j]] = [p[j], p[i]]; }
    if (p.some((v, k) => v !== k)) return p; // never the identity order
  }
}

// perms[i][pos] is the index of the original option shown at position pos
function makePerms(parsed, usedSignatures) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const perms = parsed.questions.map((q) =>
      isShuffleable(q) ? randomPerm(q.options.length) : [...q.options.keys()]);
    const sig = perms.map((p) => p.join('')).join('|');
    if (!usedSignatures.has(sig)) { usedSignatures.add(sig); return perms; }
  }
  throw new Error('could not generate a unique option order; add more shuffle-safe questions');
}

function encodeCode(code) {
  const bits = code.toString(2).padStart(CODE_BITS, '0');
  return FRAME + [...bits].map((b) => ZW[Number(b)]).join('');
}

function buildCopy(parsed, perms, code) {
  const tag = encodeCode(code);
  const out = [];
  if (parsed.header) out.push(parsed.header, '');
  parsed.questions.forEach((q, i) => {
    const sp = q.stem.indexOf(' ');
    const stem = sp > 0 ? q.stem.slice(0, sp) + tag + q.stem.slice(sp) : q.stem + tag;
    out.push(`Q${q.n}. ${stem}`);
    perms[i].forEach((orig, pos) => out.push(`${LETTERS[pos]}) ${q.options[orig]}`));
    out.push('');
  });
  return out.join('\n');
}

// answers are the original letters per question; returns the letters for this centre's order
function remapAnswers(answers, perms) {
  return answers.map((letter, i) => {
    const orig = LETTERS.indexOf(String(letter).toUpperCase());
    return orig < 0 ? null : LETTERS[perms[i].indexOf(orig)];
  });
}

function extractCode(text) {
  const re = new RegExp(FRAME + '([' + ZW[0] + ZW[1] + ']{' + CODE_BITS + '})', 'g');
  const votes = new Map();
  let m;
  while ((m = re.exec(text))) {
    const code = parseInt([...m[1]].map((c) => (c === ZW[1] ? 1 : 0)).join(''), 2);
    votes.set(code, (votes.get(code) || 0) + 1);
  }
  if (!votes.size) return null;
  const [code, n] = [...votes].sort((a, b) => b[1] - a[1])[0];
  return { code, votes: n, total: [...votes.values()].reduce((a, b) => a + b, 0) };
}

// Works out the option order of a leaked text by matching each option to the master paper.
function readOrder(master, leakedText, lenient = false) {
  const leaked = parsePaper(leakedText, lenient).questions;
  const sim = lenient ? fuzzy : similarity, min = lenient ? 0.6 : 0.5;
  return master.questions.map((mq) => {
    const lq = leaked.find((q) => q.n === mq.n);
    if (!lq || lq.options.length !== mq.options.length) return null;
    const perm = lq.options.map((o) => {
      let best = -1, bestScore = 0;
      mq.options.forEach((mo, i) => { const s = sim(o, mo); if (s > bestScore) { bestScore = s; best = i; } });
      return bestScore >= min ? best : -1;
    });
    return !perm.includes(-1) && new Set(perm).size === perm.length ? perm : null;
  });
}

function scoreCentre(read, perms) {
  let comparable = 0, matched = 0;
  perms.forEach((p, i) => {
    if (!read[i] || p.every((v, k) => v === k)) return; // unshuffled question carries no signal
    comparable++;
    if (p.every((v, k) => v === read[i][k])) matched++;
  });
  return { comparable, matched, score: comparable ? matched / comparable : 0 };
}

module.exports = { parsePaper, isShuffleable, makePerms, buildCopy, remapAnswers, extractCode, readOrder, scoreCentre };
