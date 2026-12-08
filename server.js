'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const internshipApi = require('./api/internships');

const publicDir = path.resolve(__dirname, 'public');
const staticFiles = {
  '/': path.join(__dirname, 'public', 'internship-design.html'),
  '/internship-design.html': path.join(__dirname, 'public', 'internship-design.html'),
  '/internship-theme.css': path.join(__dirname, 'public', 'internship-theme.css'),
  '/internship-app.js': path.join(__dirname, 'public', 'internship-app.js')
};
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};
const compressible = new Set(['.html', '.js', '.css', '.svg', '.json']);
const staticCache = new Map();

async function getStaticAsset(file) {
  const stat = await fs.promises.stat(file);
  if (!stat.isFile()) return null;
  const cached = staticCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached;
  const ext = path.extname(file).toLowerCase();
  const raw = await fs.promises.readFile(file);
  const gzipped = compressible.has(ext) && raw.length >= 512 ? zlib.gzipSync(raw, { level: 6 }) : null;
  const entry = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    etag: `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`,
    contentType: types[ext] || 'application/octet-stream',
    raw,
    gzipped
  };
  staticCache.set(file, entry);
  return entry;
}

function sendGzippableJson(req, res) {
  const originalEnd = res.end.bind(res);
  res.end = (chunk, encoding, cb) => {
    const accept = String(req.headers?.['accept-encoding'] || '');
    const contentType = String(res.getHeader('Content-Type') || '');
    const isTextApi = contentType.includes('application/json') || contentType.includes('text/csv');
    if (chunk && isTextApi && accept.includes('gzip') && !res.getHeader('Content-Encoding')) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding || 'utf8');
      if (buf.length >= 512) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        return originalEnd(zlib.gzipSync(buf, { level: 6 }), cb);
      }
    }
    return originalEnd(chunk, encoding, cb);
  };
}

async function handleAppRequest(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/api/internships') {
    sendGzippableJson(req, res);
    try { return await internshipApi(req, res); }
    catch (error) {
      console.error('[internships]', error);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ error: true, code: 'SERVER_ERROR', message: 'ระบบขัดข้อง กรุณาลองใหม่' }));
    }
  }
  if (url.pathname.startsWith('/api/')) { res.statusCode = 404; return res.end('Not found'); }
  let relative;
  try { relative = decodeURIComponent(url.pathname === '/' ? '/internship-design.html' : url.pathname); }
  catch { res.statusCode = 400; return res.end('Bad request'); }
  const file = Object.hasOwn(staticFiles, relative) ? staticFiles[relative] : path.resolve(publicDir, `.${relative}`);
  if (file !== publicDir && !file.startsWith(publicDir + path.sep)) { res.statusCode = 403; return res.end('Forbidden'); }
  try {
    const asset = await getStaticAsset(file);
    if (!asset) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('ETag', asset.etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.headers?.['if-none-match'] === asset.etag) {
      res.statusCode = 304;
      return res.end();
    }
    if (asset.gzipped && String(req.headers?.['accept-encoding'] || '').includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      return res.end(asset.gzipped);
    }
    return res.end(asset.raw);
  } catch {
    res.statusCode = 404;
    return res.end('Not found');
  }
}

function createAppServer() {
  return http.createServer(handleAppRequest);
}

if (require.main === module) {
  const server = createAppServer();
  const port = Number(process.env.PORT || 3000);
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') {
      console.error(`ไม่สามารถเปิดเซิร์ฟเวอร์ได้: พอร์ต ${port} ถูกใช้งานอยู่แล้ว (ปิดโปรเซสเดิมก่อน หรือรันด้วย PORT=3001 npm start)`);
      process.exit(1);
    }
    throw error;
  });
  server.listen(port, '0.0.0.0', () => console.log(`internship: http://localhost:${port}/internship-design.html`));
}

module.exports = handleAppRequest;
module.exports.createAppServer = createAppServer;
