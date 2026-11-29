'use strict';
// End-to-end test in local mode: issue, time-lock, open, trace, then tamper with the log.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghostprint-'));
process.env.STORE = 'local';
process.env.LOCAL_DATA_DIR = dir;
process.env.ADMIN_KEY = 'test-admin-key-1';

const issue = require('../src/issue/index.js').handler;
const open = require('../src/open/index.js').handler;
const trace = require('../src/trace/index.js').handler;
const verify = require('../src/verify/index.js').handler;
const admin = { 'x-admin-key': 'test-admin-key-1' };
const call = async (h, body, extra = {}) => { const r = await h({ headers: admin, body: JSON.stringify(body), ...extra }); return { status: r.statusCode, json: JSON.parse(r.body) }; };

(async () => {
  const req = JSON.parse(fs.readFileSync(path.join(__dirname, '../sample/issue-request.json'), 'utf8'));
  req.unlockAt = new Date(Date.now() + 1500).toISOString();

  assert.strictEqual((await issue({ headers: {}, body: JSON.stringify(req) })).statusCode, 401);
  const issued = await call(issue, req);
  assert.strictEqual(issued.status, 200);
  const { paperId, copies } = issued.json;
  const nag = copies.find((c) => c.centreId === 'NAG-03');
  console.log('1. issued', copies.length, 'encrypted copies, paper', paperId);

  const locked = await call(open, { paperId, centreId: 'NAG-03', accessCode: nag.accessCode });
  assert.strictEqual(locked.status, 403);
  console.log('2. time-lock refused the early open (', locked.json.secondsRemaining, 's left )');
  assert.strictEqual((await call(open, { paperId, centreId: 'NAG-03', accessCode: 'WRONG123' })).status, 401);

  await new Promise((r) => setTimeout(r, 1700));
  const opened = await call(open, { paperId, centreId: 'NAG-03', accessCode: nag.accessCode });
  assert.strictEqual(opened.status, 200);
  assert.ok(opened.json.text.includes('Q1.'));
  console.log('3. after unlock, NAG-03 opened its copy');

  // the leak: NAG-03's paper retyped (hidden characters gone, capitals, extra spaces)
  const leak = opened.json.text.replace(/[\u200B\u200C\u2060]/g, '').split('\n').map((l) => '  ' + l.toUpperCase()).join('\n');
  const t1 = await call(trace, { paperId, text: leak });
  assert.strictEqual(t1.json.verdict.centreId, 'NAG-03');
  console.log('4. retyped leak ->', t1.json.verdict.centreId, t1.json.verdict.confidence);
  const t2 = await call(trace, { paperId, text: opened.json.text });
  assert.strictEqual(t2.json.verdict.centreId, 'NAG-03');
  assert.strictEqual(t2.json.verdict.confidence, 'high');
  console.log('5. copy-pasted leak ->', t2.json.verdict.centreId, t2.json.verdict.confidence);
  console.log('   report:', t2.json.report);

  const unrelated = await call(trace, { paperId, text: 'Q1. Something completely different about cooking\nA) rice\nB) dal\nC) roti\nD) tea\n' });
  assert.strictEqual(unrelated.json.verdict.centreId, null);
  console.log('6. unrelated text -> inconclusive (no false accusation)');

  const v = await verify({ queryStringParameters: { paperId } }).then((r) => JSON.parse(r.body));
  assert.ok(v.ok);
  const lf = path.join(dir, 'ledger.json');
  const led = JSON.parse(fs.readFileSync(lf, 'utf8'));
  led[paperId][2].payload = JSON.stringify({ centreId: 'DEL-04', tampered: true });
  fs.writeFileSync(lf, JSON.stringify(led));
  const v2 = await verify({ queryStringParameters: { paperId } }).then((r) => JSON.parse(r.body));
  assert.strictEqual(v2.ok, false);
  assert.strictEqual(v2.brokenAt, 2);
  console.log('7. ledger intact, then edited entry 2 -> verification broke at entry', v2.brokenAt);
  console.log('all end-to-end tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
