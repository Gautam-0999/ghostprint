'use strict';
// Hash-chained log. Each entry includes the previous entry's hash, so changing or
// deleting an old entry breaks every hash after it. Tamper-evident, not tamper-proof.
const crypto = require('crypto');
const store = require('./store');

const GENESIS = '0'.repeat(64);
const hashEntry = (e) =>
  crypto.createHash('sha256').update(JSON.stringify([e.paperId, e.seq, e.prevHash, e.type, e.payload, e.ts])).digest('hex');

async function append(paperId, type, payloadObj) {
  const payload = JSON.stringify(payloadObj); // kept as a string so the hash is reproducible
  for (let attempt = 0; attempt < 5; attempt++) {
    const last = await store.ledgerLast(paperId);
    const e = { paperId, seq: last ? last.seq + 1 : 0, prevHash: last ? last.hash : GENESIS, type, payload, ts: new Date().toISOString() };
    e.hash = hashEntry(e);
    try { await store.ledgerPut(e); return e; }
    catch (err) { if (err.name !== 'ConditionalCheckFailedException') throw err; }
  }
  throw new Error('ledger contention, retry');
}

async function verify(paperId) {
  const items = await store.ledgerList(paperId);
  let prev = GENESIS;
  for (const e of items) {
    if (e.prevHash !== prev || hashEntry(e) !== e.hash) return { ok: false, length: items.length, brokenAt: e.seq };
    prev = e.hash;
  }
  return { ok: true, length: items.length, head: prev };
}

module.exports = { append, verify, list: (paperId) => store.ledgerList(paperId) };
