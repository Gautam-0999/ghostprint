'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const fp = require('../src/shared/fingerprint');

const master = fp.parsePaper(fs.readFileSync(path.join(__dirname, '../sample/dummy-paper.txt'), 'utf8'));
assert.strictEqual(master.questions.length, 8);
assert.strictEqual(master.questions.filter(fp.isShuffleable).length, 7); // Q8 has "All of the above"

const used = new Set();
const centres = ['PUNE-01', 'MUM-02', 'NAG-03', 'DEL-04', 'BLR-05'];
const copies = centres.map((c, i) => { const perms = fp.makePerms(master, used); return { c, perms, text: fp.buildCopy(master, perms, i + 1) }; });

// 1) hidden code
copies.forEach((x, i) => assert.strictEqual(fp.extractCode(x.text).code, i + 1));

// 2) option order survives losing the hidden characters, new spacing and capitals
const target = 2; // NAG-03
const retyped = copies[target].text.replace(/[\u200B\u200C\u2060]/g, '').split('\n').map((l) => '  ' + l.toUpperCase() + '   ').join('\n');
assert.strictEqual(fp.extractCode(retyped), null);
const read = fp.readOrder(master, retyped);
const ranked = copies.map((x) => ({ c: x.c, ...fp.scoreCentre(read, x.perms) })).sort((a, b) => b.score - a.score);
console.log('ranking after retyping:', ranked.map((r) => `${r.c} ${r.matched}/${r.comparable}`).join(', '));
assert.strictEqual(ranked[0].c, centres[target]);
assert.strictEqual(ranked[0].score, 1);
assert.ok(ranked[1].score < 0.5);

// 3) answer key remap
const ans = ['B', 'C', 'C', 'B', 'D', 'B', 'C', 'D'];
const key = fp.remapAnswers(ans, copies[0].perms);
const q1 = fp.parsePaper(copies[0].text.replace(/[\u200B\u200C\u2060]/g, '')).questions[0];
assert.strictEqual(q1.options['ABCD'.indexOf(key[0])], 'Carbon dioxide');
console.log('all fingerprint tests passed');
