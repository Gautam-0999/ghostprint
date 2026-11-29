'use strict';
// POST /open with { paperId, centreId, accessCode }
// The copy is only decrypted after its unlock time.
const crypto = require('crypto');
const store = require('../shared/store');
const chain = require('../shared/chain');

const resp = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

exports.handler = async (event) => {
  try {
    const { paperId, centreId, accessCode } = JSON.parse(event.body || '{}');
    const copy = paperId && centreId ? await store.getCopy(String(paperId), String(centreId)) : null;
    if (!copy || !sameHash(sha256(String(accessCode || '').trim().toUpperCase()), copy.accessHash)) {
      return resp(401, { error: 'invalid paper, centre or access code' });
    }
    const msLeft = Date.parse(copy.unlockAt) - Date.now();
    if (msLeft > 0) return resp(403, { error: 'locked', unlockAt: copy.unlockAt, secondsRemaining: Math.ceil(msLeft / 1000) });

    const blob = await store.getBlob(copy.objectKey);
    const key = await store.unwrapKey(copy.wrappedKey);
    const d = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12));
    d.setAuthTag(blob.subarray(12, 28));
    const text = Buffer.concat([d.update(blob.subarray(28)), d.final()]).toString('utf8');
    key.fill(0);
    if (sha256(text) !== copy.copyHash) return resp(500, { error: 'integrity check failed' });

    await chain.append(String(paperId), 'COPY_OPENED', { centreId: copy.centreId });
    return resp(200, { paperId, centreId: copy.centreId, openedAt: new Date().toISOString(), text });
  } catch (err) {
    console.error(err);
    return resp(500, { error: 'open failed' });
  }
};
