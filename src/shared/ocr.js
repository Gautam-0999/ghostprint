'use strict';
// Reads text from a photo with Amazon Textract. Not available in local mode.
const store = require('./store');

async function readImage(base64) {
  if (store.mode === 'local') {
    const e = new Error('Photo tracing uses Amazon Textract and is only available on the AWS deployment, not in local mode.');
    e.code = 'NO_OCR';
    throw e;
  }
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length < 1000 || bytes.length > 5 * 1024 * 1024) throw new Error('image must be a JPEG or PNG under 5 MB');
  const { TextractClient, DetectDocumentTextCommand } = require('@aws-sdk/client-textract');
  const r = await new TextractClient({}).send(new DetectDocumentTextCommand({ Document: { Bytes: bytes } }));
  return (r.Blocks || []).filter((b) => b.BlockType === 'LINE').map((b) => b.Text).join('\n');
}

module.exports = { readImage };
