'use strict';
// GET /verify?paperId=... recomputes the hash chain and lists its entries
const chain = require('../shared/chain');

const resp = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  try {
    const paperId = (event.queryStringParameters || {}).paperId;
    if (!paperId) return resp(400, { error: 'paperId is required' });
    const result = await chain.verify(paperId);
    const entries = (await chain.list(paperId)).map((e) => ({
      seq: e.seq, type: e.type, ts: e.ts, hash: e.hash.slice(0, 16), payload: JSON.parse(e.payload),
    }));
    return resp(200, { paperId, ...result, entries });
  } catch (err) {
    console.error(err);
    return resp(500, { error: 'verify failed' });
  }
};
