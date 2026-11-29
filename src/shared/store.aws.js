'use strict';
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { KMSClient, GenerateDataKeyCommand, DecryptCommand } = require('@aws-sdk/client-kms');

const E = process.env;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const kms = new KMSClient({});

const query = async (TableName, paperId, forward) => (await db.send(new QueryCommand({
  TableName, KeyConditionExpression: 'paperId = :p', ExpressionAttributeValues: { ':p': paperId },
  ScanIndexForward: forward, ConsistentRead: true,
}))).Items || [];

module.exports = {
  mode: 'aws',
  putPaper: (Item) => db.send(new PutCommand({ TableName: E.PAPERS_TABLE, Item })),
  getPaper: async (paperId) => (await db.send(new GetCommand({ TableName: E.PAPERS_TABLE, Key: { paperId } }))).Item || null,
  putCopy: (Item) => db.send(new PutCommand({ TableName: E.COPIES_TABLE, Item })),
  getCopy: async (paperId, centreId) => (await db.send(new GetCommand({ TableName: E.COPIES_TABLE, Key: { paperId, centreId } }))).Item || null,
  listCopies: (paperId) => query(E.COPIES_TABLE, paperId, true),
  putBlob: (Key, Body) => s3.send(new PutObjectCommand({ Bucket: E.BUCKET, Key, Body, ContentType: 'application/octet-stream' })),
  getBlob: async (Key) => Buffer.from(await (await s3.send(new GetObjectCommand({ Bucket: E.BUCKET, Key }))).Body.transformToByteArray()),
  ledgerLast: async (paperId) => (await db.send(new QueryCommand({
    TableName: E.LEDGER_TABLE, KeyConditionExpression: 'paperId = :p', ExpressionAttributeValues: { ':p': paperId },
    ScanIndexForward: false, Limit: 1, ConsistentRead: true,
  }))).Items[0] || null,
  ledgerPut: (Item) => db.send(new PutCommand({ TableName: E.LEDGER_TABLE, Item, ConditionExpression: 'attribute_not_exists(seq)' })),
  ledgerList: (paperId) => query(E.LEDGER_TABLE, paperId, true),
  newDataKey: async () => {
    const r = await kms.send(new GenerateDataKeyCommand({ KeyId: E.KEY_ID, KeySpec: 'AES_256' }));
    return { plaintext: Buffer.from(r.Plaintext), wrapped: Buffer.from(r.CiphertextBlob).toString('base64') };
  },
  unwrapKey: async (wrapped) =>
    Buffer.from((await kms.send(new DecryptCommand({ CiphertextBlob: Buffer.from(wrapped, 'base64'), KeyId: E.KEY_ID }))).Plaintext),
};
