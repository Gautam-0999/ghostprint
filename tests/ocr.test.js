'use strict';
// Simulates OCR damage on a photographed paper (lost Q, 'A.' labels, o read as 0). The trace should still work.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const fp = require('../src/shared/fingerprint');

const master = fp.parsePaper(fs.readFileSync(path.join(__dirname, '../sample/dummy-paper.txt'), 'utf8'));
const used = new Set();
const centres = ['PUNE-01', 'MUM-02', 'NAG-03', 'DEL-04', 'BLR-05'];
const copies = centres.map((c, i) => { const perms = fp.makePerms(master, used); return { c, perms, text: fp.buildCopy(master, perms, i + 1) }; });

const target = 3; // DEL-04
let qn = 0;
const ocr = copies[target].text.replace(/[\u200B\u200C\u2060]/g, '').split('\n').map((l) => {
  if (/^Q\d+\./.test(l)) { qn++; return l.replace(/^Q/, ''); }               // the "Q" is lost
  if (/^[A-D]\) /.test(l)) { l = l.replace(/^([A-D])\) /, '$1. '); return qn % 2 === 0 ? l.replace(/o/g, '0') : l; } // misread o as 0 on some questions
  return l;
}).join('\n');

const read = fp.readOrder(master, ocr, true);
const ranked = copies.map((x) => ({ c: x.c, ...fp.scoreCentre(read, x.perms) })).sort((a, b) => b.score - a.score);
console.log('OCR-style ranking:', ranked.map((r) => `${r.c} ${r.matched}/${r.comparable}`).join(', '));
assert.strictEqual(ranked[0].c, centres[target]);
assert.ok(ranked[0].comparable >= 4, 'enough questions stayed readable');
assert.strictEqual(ranked[0].score, 1);
assert.ok(ranked[1].score < 0.5);
console.log('ocr tolerance tests passed');
