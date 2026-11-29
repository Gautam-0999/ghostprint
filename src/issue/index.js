'use strict';
// POST /issue (needs the x-admin-key header)
// Splits one paper into an encrypted, fingerprinted copy for each centre.
const crypto = require('crypto');
const store = require('../shared/store');
const fp = require('../shared/fingerprint');
const chain = require('../shared/chain');
const demo = require('../shared/demo');

const resp = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

exports.handler = async (event) => {
  try {
    const isAdmin = (event.headers || {})['x-admin-key'] === process.env.ADMIN_KEY;
    let b = JSON.parse(event.body || '{}');
    const isDemo = !isAdmin && b.demo === true;
    if (!isAdmin && !isDemo) return resp(401, { error: 'unauthorized' });
    if (isDemo) b = demo.request(); // a visitor cannot choose the content: it is always the fictional paper
    const centres = b.centres;
    if (!b.title || !b.paperText) return resp(400, { error: 'title and paperText are required' });
    if (!Array.isArray(centres) || centres.length < 2 || centres.length > 30 ||
        new Set(centres).size !== centres.length || !centres.every((c) => /^[A-Za-z0-9_-]{2,24}$/.test(c))) {
      return resp(400, { error: 'centres must be 2-30 unique ids (letters, digits, _ or -)' });
    }
    const unlock = new Date(b.unlockAt);
    if (isNaN(unlock)) return resp(400, { error: 'unlockAt must be an ISO date-time, e.g. 2026-12-01T09:00:00+05:30' });

    const master = fp.parsePaper(b.paperText);
    if (!master.questions.length || master.questions.some((q) => q.options.length < 2 || q.options.length > 4)) {
      return resp(400, { error: 'paper must use "Q1. ..." with 2-4 options "A) ..." per question' });
    }
    if (master.questions.filter(fp.isShuffleable).length < 5) {
      return resp(400, { error: 'need at least 5 shuffle-safe questions (3-4 options, no "all of the above")' });
    }
    if (b.answers && b.answers.length !== master.questions.length) {
      return resp(400, { error: 'answers must have one letter per question' });
    }

    const paperId = 'P' + crypto.randomBytes(5).toString('hex');
    const unlockAt = unlock.toISOString();
    const masterJson = JSON.stringify(master);

    await store.putPaper({
      paperId, title: b.title, examName: b.examName || '', unlockAt, centres, demo: isDemo,
      master: masterJson, masterHash: sha256(masterJson), createdAt: new Date().toISOString(),
    });
    await chain.append(paperId, 'PAPER_CREATED', { masterHash: sha256(masterJson), unlockAt, centres });

    const used = new Set();
    const copies = [];
    for (let i = 0; i < centres.length; i++) {
      const centreId = centres[i];
      const perms = fp.makePerms(master, used);
      const text = fp.buildCopy(master, perms, i + 1); // code = position in the centre list + 1

      // a KMS data key encrypts the copy; only the wrapped key is stored
      const dk = await store.newDataKey();
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', dk.plaintext, iv);
      const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      const objectKey = `papers/${paperId}/${centreId}.enc`;
      await store.putBlob(objectKey, Buffer.concat([iv, cipher.getAuthTag(), ct])); // iv(12)|tag(16)|ciphertext
      dk.plaintext.fill(0);

      const accessCode = crypto.randomBytes(4).toString('hex').toUpperCase(); // shown once, stored hashed
      const copyHash = sha256(text);
      await store.putCopy({
        paperId, centreId, code: i + 1, perms: JSON.stringify(perms), copyHash, objectKey,
        wrappedKey: dk.wrapped, unlockAt, accessHash: sha256(accessCode),
        answerKey: b.answers ? JSON.stringify(fp.remapAnswers(b.answers, perms)) : null,
      });
      await chain.append(paperId, 'COPY_ISSUED', { centreId, copyHash, objectKey });
      copies.push({ centreId, copyHash, accessCode });
    }

    return resp(200, { paperId, unlockAt, storeMode: store.mode, copies });
  } catch (err) {
    console.error(err);
    return resp(500, { error: 'issue failed', detail: err.message });
  }
};
