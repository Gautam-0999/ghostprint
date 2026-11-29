'use strict';
// Local mode: JSON files and a local key file instead of DynamoDB, S3 and KMS.
// For development only. It gives none of the protection KMS gives.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = process.env.LOCAL_DATA_DIR || path.join(__dirname, '../../local/data');
fs.mkdirSync(path.join(DIR, 'blobs'), { recursive: true });

const file = (n) => path.join(DIR, n + '.json');
const load = (n) => (fs.existsSync(file(n)) ? JSON.parse(fs.readFileSync(file(n), 'utf8')) : {});
const save = (n, o) => fs.writeFileSync(file(n), JSON.stringify(o, null, 1));
const blobPath = (k) => path.join(DIR, 'blobs', k.replace(/[\\/]/g, '__'));

const keyFile = path.join(DIR, 'master.key');
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'));
const master = () => Buffer.from(fs.readFileSync(keyFile, 'utf8'), 'hex');

module.exports = {
  mode: 'local',
  putPaper: async (item) => { const o = load('papers'); o[item.paperId] = item; save('papers', o); },
  getPaper: async (id) => load('papers')[id] || null,
  putCopy: async (item) => { const o = load('copies'); (o[item.paperId] ||= {})[item.centreId] = item; save('copies', o); },
  getCopy: async (id, c) => (load('copies')[id] || {})[c] || null,
  listCopies: async (id) => Object.values(load('copies')[id] || {}),
  putBlob: async (k, body) => fs.writeFileSync(blobPath(k), body),
  getBlob: async (k) => fs.readFileSync(blobPath(k)),
  ledgerLast: async (id) => { const l = load('ledger')[id] || []; return l[l.length - 1] || null; },
  ledgerPut: async (entry) => {
    const o = load('ledger');
    const l = (o[entry.paperId] ||= []);
    if (l.length !== entry.seq) { const e = new Error('seq taken'); e.name = 'ConditionalCheckFailedException'; throw e; }
    l.push(entry); save('ledger', o);
  },
  ledgerList: async (id) => load('ledger')[id] || [],
  newDataKey: async () => {
    const plaintext = crypto.randomBytes(32), iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', master(), iv);
    const ct = Buffer.concat([c.update(plaintext), c.final()]);
    return { plaintext, wrapped: Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64') };
  },
  unwrapKey: async (wrapped) => {
    const b = Buffer.from(wrapped, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', master(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  },
};
