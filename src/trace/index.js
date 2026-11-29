'use strict';
// POST /trace with { paperId, text } or { paperId, imageBase64 }
// Ranks which centre's copy a leaked paper most likely came from.
// Needs the admin key, except for the made-up demo papers.
const store = require('../shared/store');
const chain = require('../shared/chain');
const fp = require('../shared/fingerprint');
const ocr = require('../shared/ocr');

const resp = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const pct = (x) => Math.round(x * 100) + '%';

exports.handler = async (event) => {
  try {
    const isAdmin = (event.headers || {})['x-admin-key'] === process.env.ADMIN_KEY;
    const body = JSON.parse(event.body || '{}');
    if (!body.paperId || (!body.text && !body.imageBase64)) return resp(400, { error: 'paperId and either the leaked text or a photo are required' });

    const paper = await store.getPaper(String(body.paperId));
    if (!paper || (!isAdmin && !paper.demo)) return isAdmin ? resp(404, { error: 'unknown paperId' }) : resp(401, { error: 'unauthorized' });

    let text = String(body.text || ''), source = 'text';
    if (body.imageBase64) {
      try { text = await ocr.readImage(String(body.imageBase64)); source = 'photo'; }
      catch (e) {
        return e.code === 'NO_OCR' ? resp(501, { error: e.message }) : resp(502, { error: 'could not read the photo', detail: e.message });
      }
    }
    if (text.length < 20) return resp(400, { error: source === 'photo' ? 'no readable text found in the photo; try a sharper, well-lit photo' : 'leaked text is too short' });

    const master = JSON.parse(paper.master);
    const copies = await store.listCopies(paper.paperId);

    // hidden code (text only) and option order (text and photo)
    const inv = fp.extractCode(text);
    const invCopy = inv ? copies.find((c) => c.code === inv.code) : null;
    const read = fp.readOrder(master, text, source === 'photo');
    const ranking = copies
      .map((c) => ({ centreId: c.centreId, ...fp.scoreCentre(read, JSON.parse(c.perms)) }))
      .sort((a, b) => b.score - a.score || b.matched - a.matched);
    const top = ranking[0], second = ranking[1];
    const contentStrong = top && top.comparable >= 4 && top.score >= 0.8 && top.score - (second ? second.score : 0) >= 0.3;

    let centreId = null, confidence = 'none';
    const reasons = [];
    if (source === 'photo') reasons.push('text was read from a photo with Amazon Textract; misread words can make some questions unreadable, which lowers the evidence');
    if (contentStrong) {
      centreId = top.centreId;
      reasons.push(`option order matches ${top.centreId} on ${top.matched} of ${top.comparable} readable shuffled questions (next best ${second ? pct(second.score) : 'n/a'})`);
      if (invCopy && invCopy.centreId === top.centreId) { confidence = 'high'; reasons.push('the invisible centre code agrees'); }
      else if (invCopy) { confidence = 'medium'; reasons.push(`the invisible code points to ${invCopy.centreId}; the layers disagree, which can mean deliberate tampering (the invisible code is easy to copy)`); }
      else { confidence = top.score === 1 && top.comparable >= 5 ? 'high' : 'medium'; if (source === 'text') reasons.push('no invisible code survived in this text'); }
    } else if (invCopy) {
      centreId = invCopy.centreId; confidence = 'medium';
      reasons.push('only the invisible centre code identifies the centre; the option order was not readable or not conclusive. The invisible code can be removed or copied, so treat this as a lead');
    } else {
      reasons.push('no invisible code and no conclusive option-order match; the text may be too heavily rewritten, too unclear, or may not come from this paper');
    }

    // per-question evidence for the suspected centre
    const evCopy = copies.find((c) => c.centreId === (centreId || (top && top.centreId)));
    const evidence = evCopy ? master.questions.map((q, i) => {
      const p = JSON.parse(evCopy.perms)[i], r = read[i];
      if (p.every((v, k) => v === k)) return { n: q.n, status: 'fixed' };
      if (!r) return { n: q.n, status: 'unreadable' };
      return { n: q.n, status: p.every((v, k) => v === r[k]) ? 'match' : 'differ', seen: r.map((x) => 'ABCD'[x]).join('') };
    }) : [];

    const entries = await chain.list(paper.paperId);
    const custody = centreId ? entries
      .filter((e) => { try { return JSON.parse(e.payload).centreId === centreId; } catch { return false; } })
      .map((e) => ({ type: e.type, ts: e.ts })) : [];
    const integrity = await chain.verify(paper.paperId);
    await chain.append(paper.paperId, 'TRACE_RUN', { centreId, confidence, source });

    const opened = custody.find((c) => c.type === 'COPY_OPENED');
    const report = centreId
      ? `Leak trace for "${paper.title}" (${source === 'photo' ? 'photographed copy' : 'text copy'}). Most likely source: centre ${centreId} (confidence: ${confidence}). Evidence: ${reasons.join('; ')}. ` +
        `Custody: copy issued ${custody.find((c) => c.type === 'COPY_ISSUED')?.ts || 'n/a'}; ` +
        `${opened ? 'opened ' + opened.ts : 'no open event recorded'}. Ledger integrity: ${integrity.ok ? 'intact' : 'BROKEN at entry ' + integrity.brokenAt}. ` +
        'This identifies a centre\'s copy, not a person, and is an investigative lead, not proof.'
      : `Leak trace for "${paper.title}": inconclusive. ${reasons.join('; ')}.`;

    return resp(200, { paperId: paper.paperId, source, verdict: { centreId, confidence, reasons },
      invisible: inv && { ...inv, centreId: invCopy ? invCopy.centreId : null }, ranking, evidence, custody,
      ledger: integrity, report, readText: source === 'photo' ? text.slice(0, 1500) : undefined });
  } catch (err) {
    console.error(err);
    return resp(500, { error: 'trace failed', detail: err.message });
  }
};
