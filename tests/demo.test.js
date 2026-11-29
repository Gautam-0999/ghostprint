'use strict';
// Public demo: anyone can run it, real papers still need the admin key.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.STORE = 'local';
process.env.LOCAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ghostprint-demo-'));
process.env.ADMIN_KEY = 'test-admin-key-1';

const issue = require('../src/issue/index.js').handler;
const trace = require('../src/trace/index.js').handler;
const web = require('../src/web/index.js').handler;
const call = async (h, body, headers = {}) => { const r = await h({ headers, body: JSON.stringify(body) }); return { status: r.statusCode, json: JSON.parse(r.body) }; };

(async () => {
  const d = await call(issue, { demo: true });
  assert.strictEqual(d.status, 200);
  assert.strictEqual(d.json.copies.length, 5);
  assert.ok(Date.parse(d.json.unlockAt) - Date.now() < 25000, 'demo unlocks within ~20 seconds');

  const evil = await call(issue, { demo: true, title: 'x', paperText: 'Q1. real paper', centres: ['A1', 'B2'] });
  assert.strictEqual(evil.status, 200);
  assert.strictEqual(evil.json.copies.length, 5, 'a visitor cannot choose the content');

  assert.strictEqual((await call(issue, { title: 'real', paperText: 'x', centres: ['A1', 'B2'] })).status, 401);
  const t = await call(trace, { paperId: d.json.paperId, text: 'Q1. nothing in common with the paper\nA) a\nB) b\nC) c\nD) d' });
  assert.strictEqual(t.status, 200);

  const real = await call(issue, { title: 'Real', unlockAt: new Date(Date.now() + 5000).toISOString(), centres: ['AA-1', 'BB-2'],
    paperText: fs.readFileSync(path.join(__dirname, '../sample/dummy-paper.txt'), 'utf8') }, { 'x-admin-key': 'test-admin-key-1' });
  assert.strictEqual(real.status, 200);
  const noKey = await call(trace, { paperId: real.json.paperId, text: 'Q1. something long enough to pass the check' });
  assert.strictEqual(noKey.status, 401, 'real papers cannot be traced without the key');

  const page = await web({});
  assert.ok(page.body.includes('Run the demo'));
  console.log('demo mode tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
