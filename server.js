'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const internshipApi = require('./api/internships');
const publicDir = path.resolve(__dirname, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/internships') {
    try { return await internshipApi(req, res); }
    catch (error) { console.error('[internships]', error); res.statusCode = 500; res.setHeader('Content-Type', 'application/json; charset=utf-8'); return res.end(JSON.stringify({ error: true, code: 'SERVER_ERROR', message: 'ระบบขัดข้อง กรุณาลองใหม่' })); }
  }
  if (url.pathname.startsWith('/api/')) { res.statusCode = 404; return res.end('Not found'); }
  const relative = decodeURIComponent(url.pathname === '/' ? '/internship-design.html' : url.pathname);
  const file = path.resolve(publicDir, `.${relative}`);
  if (file !== publicDir && !file.startsWith(publicDir + path.sep)) { res.statusCode = 403; return res.end('Forbidden'); }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(file).pipe(res);
  });
});
const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log(`ฝึกดี: http://localhost:${port}/internship-design.html`));
