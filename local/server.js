'use strict';
// Runs the same handlers as the AWS stack on http://localhost:3000. No AWS account needed.
process.env.STORE = 'local';
process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'local-dev-key-123';

const http = require('http');
const fs = require('fs');
const path = require('path');

const routes = {
  'POST /issue': require('../src/issue/index.js').handler,
  'POST /open': require('../src/open/index.js').handler,
  'POST /trace': require('../src/trace/index.js').handler,
  'GET /verify': require('../src/verify/index.js').handler,
};
const WEB = path.join(__dirname, '../src/web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-admin-key', 'access-control-allow-methods': 'GET,POST,OPTIONS' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 8e6) req.destroy(); });
    req.on('end', async () => {
      const out = await handler({ headers: req.headers, body, queryStringParameters: Object.fromEntries(url.searchParams) });
      res.writeHead(out.statusCode, { ...out.headers, ...CORS });
      res.end(out.body);
    });
    return;
  }
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const f = path.join(WEB, rel);
  if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(3000, () => console.log('Ghostprint LOCAL mode: http://localhost:3000  (admin key: ' + process.env.ADMIN_KEY + ')'));
