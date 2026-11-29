'use strict';
// Local mode (STORE=local) keeps data in files on this machine. Otherwise DynamoDB, S3 and KMS are used.
module.exports = process.env.STORE === 'local' ? require('./store.local') : require('./store.aws');
