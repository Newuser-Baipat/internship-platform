'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.INTERNSHIP_DATA_DIR || path.join(__dirname, '..', '.internship-data');
const DB = path.join(ROOT, 'data.json');
const UPLOADS = path.join(ROOT, 'uploads');
const MAX_CV_BYTES = 2.5 * 1024 * 1024;
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_BUCKET = process.env.INTERNSHIP_STORAGE_BUCKET || 'internship-cvs';
const remoteConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);
const remotePartial = Boolean(SUPABASE_URL || SUPABASE_KEY);
const send = (res, status, body, headers = {}) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  Object.entries(headers).forEach(([key, value]) => res.setHeader(key, value));
  res.end(JSON.stringify(body));
};
const fail = (res, status, code, message) => send(res, status, { error: true, code, message });
const id = () => crypto.randomUUID();

async function load() {
  if (!remoteConfigured && (remotePartial || process.env.VERCEL)) {
    const error = new Error('SUPABASE_NOT_CONFIGURED'); error.code = 'SUPABASE_NOT_CONFIGURED'; throw error;
  }
  if (remoteConfigured) {
    const rows = await supabase('/rest/v1/internship_state?select=data&id=eq.singleton');
    return rows[0]?.data || { companies: [], posts: [], applications: [], sessions: [] };
  }
  await fs.promises.mkdir(UPLOADS, { recursive: true });
  try { return JSON.parse(await fs.promises.readFile(DB, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { companies: [], posts: [], applications: [], sessions: [] };
  }
}
async function save(data) {
  if (remoteConfigured) {
    await supabase('/rest/v1/internship_state?on_conflict=id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: 'singleton', data, updated_at: new Date().toISOString() })
    });
    return;
  }
  const temp = `${DB}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.promises.writeFile(temp, JSON.stringify(data), { mode: 0o600 });
  await fs.promises.rename(temp, DB);
}
async function supabase(endpoint, options = {}) {
  // Supabase's newer sb_secret_* API keys are opaque API keys, not JWTs.
  // Send them via apikey only; keep Authorization for legacy JWT service keys.
  const authHeaders = SUPABASE_KEY.startsWith('sb_secret_')
    ? {}
    : { Authorization: `Bearer ${SUPABASE_KEY}` };
  const response = await fetch(`${SUPABASE_URL}${endpoint}`, {
    ...options,
    headers: { apikey: SUPABASE_KEY, ...authHeaders, 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  if (!response.ok) {
    const error = new Error(`SUPABASE_HTTP_${response.status}`); error.code = 'SUPABASE_UPSTREAM'; throw error;
  }
  if (response.status === 204) return null;
  const type = response.headers.get('content-type') || '';
  return type.includes('application/json') ? response.json() : Buffer.from(await response.arrayBuffer());
}
const storagePath = name => name.split('/').map(encodeURIComponent).join('/');
async function saveResume(name, file) {
  if (!remoteConfigured) return fs.promises.writeFile(path.join(UPLOADS, name), file, { mode: 0o600 });
  await supabase(`/storage/v1/object/${encodeURIComponent(SUPABASE_BUCKET)}/${storagePath(name)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/pdf', 'x-upsert': 'false' }, body: file
  });
}
async function readResume(name) {
  if (!remoteConfigured) return fs.promises.readFile(path.join(UPLOADS, name));
  return supabase(`/storage/v1/object/${encodeURIComponent(SUPABASE_BUCKET)}/${storagePath(name)}`, { method: 'GET', headers: { 'Content-Type': 'application/pdf' } });
}
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) throw new Error('TOO_BIG');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new Error('BAD_JSON'); }
}
function cookie(req, name) {
  const raw = String(req.headers?.cookie || '');
  const item = raw.split(';').map(x => x.trim()).find(x => x.startsWith(`${name}=`));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : '';
}
function companyFor(req, data) {
  const token = cookie(req, 'internship_session');
  if (!token) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const session = data.sessions.find(s => s.tokenHash === hash && s.expiresAt > Date.now());
  return session ? data.companies.find(c => c.id === session.companyId) || null : null;
}
const publicPost = p => ({ id: p.id, companyName: p.companyName, title: p.title, category: p.category, location: p.location, workMode: p.workMode, allowance: p.allowance, description: p.description, requirements: p.requirements, openings: p.openings, dueDate: p.dueDate, createdAt: p.createdAt });
function safeError(error, res) {
  if (error.code === 'SUPABASE_NOT_CONFIGURED') return fail(res, 503, 'STORAGE_NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า Supabase สำหรับระบบออนไลน์');
  if (error.code === 'SUPABASE_UPSTREAM') {
    const upstreamStatus = String(error.message || '').match(/SUPABASE_HTTP_(\d{3})/)?.[1] || 'UNKNOWN';
    return fail(res, 503, `STORAGE_UNAVAILABLE_${upstreamStatus}`, 'ระบบจัดเก็บข้อมูลขัดข้อง กรุณาลองใหม่ภายหลัง');
  }
  if (error.message === 'TOO_BIG') return fail(res, 413, 'BODY_TOO_LARGE', 'ไฟล์หรือข้อมูลมีขนาดใหญ่เกินไป');
  if (error.message === 'BAD_JSON') return fail(res, 400, 'BAD_JSON', 'ข้อมูลที่ส่งมาไม่ถูกต้อง');
  console.error('[internships] request failed', error.name, String(error.message || '').slice(0, 180));
  return fail(res, 500, 'SERVER_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่');
}

module.exports = async function internships(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const action = String(req.query?.action || url.searchParams.get('action') || 'list');
  try {
    const data = await load();
    if (req.method === 'GET' && action === 'list') {
      const posts = data.posts.filter(p => p.status === 'open' && (!p.dueDate || p.dueDate >= new Date().toISOString().slice(0, 10))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return send(res, 200, { posts: posts.map(publicPost) });
    }
    if (req.method === 'POST' && action === 'register') {
      const b = await body(req), email = String(b.email || '').trim().toLowerCase();
      const companyName = String(b.companyName || '').trim(), password = String(b.password || '');
      if (companyName.length < 2 || companyName.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200 || password.length < 10 || password.length > 200) return fail(res, 400, 'INVALID_REGISTRATION', 'กรอกชื่อบริษัท อีเมล และรหัสผ่านอย่างน้อย 10 ตัวอักษรให้ครบ');
      if (data.companies.some(c => c.email === email)) return fail(res, 409, 'EMAIL_EXISTS', 'อีเมลนี้มีบัญชีบริษัทแล้ว');
      const passwordSalt = crypto.randomBytes(16).toString('hex');
      const passwordHash = await new Promise((resolve, reject) => crypto.scrypt(password, passwordSalt, 64, (err, key) => err ? reject(err) : resolve(key.toString('hex'))));
      const company = { id: id(), name: companyName, email, passwordSalt, passwordHash, createdAt: new Date().toISOString() };
      data.companies.push(company);
      const token = crypto.randomBytes(32).toString('base64url');
      data.sessions.push({ companyId: company.id, tokenHash: crypto.createHash('sha256').update(token).digest('hex'), expiresAt: Date.now() + 14 * 86400000 });
      await save(data);
      const secure = String(req.headers?.['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
      return send(res, 201, { company: { id: company.id, name: company.name, email: company.email } }, { 'Set-Cookie': `internship_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}` });
    }
    if (req.method === 'POST' && action === 'login') {
      const b = await body(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
      const company = data.companies.find(c => c.email === email);
      const candidateHash = company ? await new Promise((resolve, reject) => crypto.scrypt(password, company.passwordSalt, 64, (err, key) => err ? reject(err) : resolve(key.toString('hex')))) : crypto.randomBytes(64).toString('hex');
      if (!company || !crypto.timingSafeEqual(Buffer.from(company.passwordHash, 'hex'), Buffer.from(candidateHash, 'hex'))) return fail(res, 401, 'LOGIN_FAILED', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
      const token = crypto.randomBytes(32).toString('base64url');
      data.sessions = data.sessions.filter(s => s.companyId !== company.id);
      data.sessions.push({ companyId: company.id, tokenHash: crypto.createHash('sha256').update(token).digest('hex'), expiresAt: Date.now() + 14 * 86400000 });
      await save(data);
      const secure = String(req.headers?.['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
      return send(res, 200, { company: { id: company.id, name: company.name, email: company.email } }, { 'Set-Cookie': `internship_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}` });
    }
    if (req.method === 'POST' && action === 'logout') {
      const token = cookie(req, 'internship_session'), hash = crypto.createHash('sha256').update(token).digest('hex');
      data.sessions = data.sessions.filter(s => s.tokenHash !== hash); await save(data);
      return send(res, 200, { ok: true }, { 'Set-Cookie': 'internship_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
    }
    const company = companyFor(req, data);
    if (req.method === 'GET' && action === 'me') return company ? send(res, 200, { company: { id: company.id, name: company.name, email: company.email } }) : fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
    if (req.method === 'GET' && action === 'company') {
      if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
      const posts = data.posts.filter(p => p.companyId === company.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return send(res, 200, { company: { id: company.id, name: company.name, email: company.email }, posts: posts.map(p => ({ ...publicPost(p), status: p.status, applicants: data.applications.filter(a => a.postId === p.id).map(a => ({ id: a.id, name: a.name, email: a.email, major: a.major, year: a.year, note: a.note, portfolioUrl: a.portfolioUrl, resumeName: a.resumeName, appliedAt: a.createdAt, status: a.status })) })) });
    }
    if (req.method === 'POST' && action === 'post') {
      if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
      const b = await body(req), title = String(b.title || '').trim(), category = String(b.category || '').trim(), location = String(b.location || '').trim();
      const description = String(b.description || '').trim(), requirements = String(b.requirements || '').trim();
      if (title.length < 4 || title.length > 140 || category.length < 2 || location.length < 2 || description.length < 20 || description.length > 6000 || requirements.length > 3000) return fail(res, 400, 'INVALID_POST', 'กรอกตำแหน่ง สาขา สถานที่ และรายละเอียดงานให้ครบ (รายละเอียดอย่างน้อย 20 ตัวอักษร)');
      const dueDate = String(b.dueDate || '');
      if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || dueDate < new Date().toISOString().slice(0, 10))) return fail(res, 400, 'INVALID_DATE', 'วันปิดรับสมัครต้องเป็นวันที่ในอนาคต');
      const post = { id: id(), companyId: company.id, companyName: company.name, title, category, location, workMode: String(b.workMode || 'Hybrid').slice(0, 30), allowance: String(b.allowance || '').trim().slice(0, 100), description, requirements, openings: Math.max(1, Math.min(99, Number(b.openings) || 1)), dueDate, status: 'open', createdAt: new Date().toISOString() };
      data.posts.push(post); await save(data); return send(res, 201, { post: publicPost(post) });
    }
    if (req.method === 'POST' && action === 'close') {
      if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
      const b = await body(req), post = data.posts.find(p => p.id === String(b.postId || '') && p.companyId === company.id);
      if (!post) return fail(res, 404, 'POST_NOT_FOUND', 'ไม่พบประกาศของบริษัทนี้');
      post.status = 'closed'; await save(data); return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && action === 'apply') {
      const b = await body(req), post = data.posts.find(p => p.id === String(b.postId || '') && p.status === 'open');
      if (!post) return fail(res, 404, 'POST_NOT_FOUND', 'ประกาศนี้ปิดรับสมัครหรือไม่พบตำแหน่ง');
      const name = String(b.name || '').trim(), email = String(b.email || '').trim().toLowerCase(), major = String(b.major || '').trim(), year = String(b.year || '').trim();
      if (name.length < 2 || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || major.length < 2 || year.length > 40) return fail(res, 400, 'INVALID_APPLICATION', 'กรอกชื่อ อีเมล และคณะ/สาขาให้ครบ');
      if (data.applications.some(a => a.postId === post.id && a.email === email)) return fail(res, 409, 'ALREADY_APPLIED', 'อีเมลนี้สมัครตำแหน่งนี้แล้ว');
      const encoded = String(b.resumeData || ''), match = encoded.match(/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return fail(res, 400, 'INVALID_RESUME', 'กรุณาแนบเรซูเม่ไฟล์ PDF');
      const file = Buffer.from(match[1], 'base64');
      if (file.length < 8 || file.length > MAX_CV_BYTES || file.subarray(0, 5).toString() !== '%PDF-') return fail(res, 413, 'INVALID_RESUME', 'ไฟล์ PDF ไม่ถูกต้องหรือใหญ่เกิน 2.5 MB');
      const resumeId = `${id()}.pdf`; await saveResume(resumeId, file);
      const application = { id: id(), postId: post.id, companyId: post.companyId, name, email, major, year, note: String(b.note || '').trim().slice(0, 2000), portfolioUrl: /^https:\/\//i.test(String(b.portfolioUrl || '')) ? String(b.portfolioUrl).slice(0, 500) : '', resumeFile: resumeId, resumeName: String(b.resumeName || 'resume.pdf').replace(/[\\/\r\n]/g, '_').slice(0, 150), createdAt: new Date().toISOString(), status: 'ใหม่' };
      data.applications.push(application); await save(data); return send(res, 201, { ok: true, applicationId: application.id });
    }
    if (req.method === 'POST' && action === 'status') {
      if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
      const b = await body(req), app = data.applications.find(a => a.id === String(b.applicationId || '') && a.companyId === company.id);
      const allowed = ['ใหม่', 'กำลังพิจารณา', 'นัดสัมภาษณ์', 'ผ่านการคัดเลือก', 'ไม่ผ่านการคัดเลือก'];
      if (!app || !allowed.includes(b.status)) return fail(res, 400, 'INVALID_STATUS', 'ไม่พบใบสมัครหรือสถานะไม่ถูกต้อง');
      app.status = b.status; await save(data); return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && action === 'resume') {
      if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
      const app = data.applications.find(a => a.id === String(req.query?.id || url.searchParams.get('id') || '') && a.companyId === company.id);
      if (!app) return fail(res, 404, 'NOT_FOUND', 'ไม่พบไฟล์เรซูเม่');
      const file = await readResume(app.resumeFile);
      res.statusCode = 200; res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Disposition', `inline; filename="resume.pdf"; filename*=UTF-8''${encodeURIComponent(app.resumeName)}`); return res.end(file);
    }
    return fail(res, 405, 'METHOD_OR_ACTION', 'ไม่รองรับคำขอนี้');
  } catch (error) { return safeError(error, res); }
};
