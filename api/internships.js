'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.INTERNSHIP_DATA_DIR || path.join(__dirname, '..', '.internship-data');
const DB = path.join(ROOT, 'data.json');
const UPLOADS = path.join(ROOT, 'uploads');
const MAX_CV_BYTES = 2.5 * 1024 * 1024;
const MAX_PROFILE_IMAGE_BYTES = 1.5 * 1024 * 1024;
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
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
const todayISO = () => new Date().toISOString().slice(0, 10);
const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;

let localCache = { dbPath: '', mtimeMs: -1, data: null };
let localMutationQueue = Promise.resolve();
function withLocalLock(fn) {
  if (remoteConfigured) return fn();
  const next = localMutationQueue.then(fn, fn);
  localMutationQueue = next.catch(() => {});
  return next;
}

async function load() {
  if (!remoteConfigured && (remotePartial || process.env.VERCEL)) {
    const error = new Error('SUPABASE_NOT_CONFIGURED'); error.code = 'SUPABASE_NOT_CONFIGURED'; throw error;
  }
  if (remoteConfigured) {
    const rows = await supabase('/rest/v1/internship_state?select=data&id=eq.singleton');
    return normalizeState(rows[0]?.data || {});
  }
  const root = process.env.INTERNSHIP_DATA_DIR || ROOT;
  const dbPath = path.join(root, 'data.json');
  const uploadsPath = path.join(root, 'uploads');
  await fs.promises.mkdir(uploadsPath, { recursive: true });
  try {
    const stat = await fs.promises.stat(dbPath);
    if (localCache.data && localCache.dbPath === dbPath && localCache.mtimeMs === stat.mtimeMs) {
      return normalizeState(structuredClone(localCache.data));
    }
    const parsed = normalizeState(JSON.parse(await fs.promises.readFile(dbPath, 'utf8')));
    localCache = { dbPath, mtimeMs: stat.mtimeMs, data: structuredClone(parsed) };
    return parsed;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const empty = normalizeState({});
    localCache = { dbPath, mtimeMs: -1, data: null };
    return empty;
  }
}
function normalizeState(data) {
  const safe = data && typeof data === 'object' ? data : {};
  for (const key of ['companies', 'students', 'posts', 'applications', 'sessions']) if (!Array.isArray(safe[key])) safe[key] = [];
  safe.sessions = safe.sessions.filter(s => !s.expiresAt || s.expiresAt > Date.now());
  return safe;
}
async function save(data) {
  if (remoteConfigured) {
    await supabase('/rest/v1/internship_state?on_conflict=id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: 'singleton', data, updated_at: new Date().toISOString() })
    });
    return;
  }
  const root = process.env.INTERNSHIP_DATA_DIR || ROOT;
  const dbPath = path.join(root, 'data.json');
  await fs.promises.mkdir(root, { recursive: true });
  const temp = `${dbPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.promises.writeFile(temp, JSON.stringify(data), { mode: 0o600 });
  await fs.promises.rename(temp, dbPath);
  try {
    const stat = await fs.promises.stat(dbPath);
    localCache = { dbPath, mtimeMs: stat.mtimeMs, data: structuredClone(data) };
  } catch {
    localCache = { dbPath, mtimeMs: -1, data: null };
  }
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
async function savePrivateFile(name, file, mimeType) {
  if (!remoteConfigured) {
    const uploadsPath = path.join(process.env.INTERNSHIP_DATA_DIR || ROOT, 'uploads');
    const target = path.join(uploadsPath, name);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    return fs.promises.writeFile(target, file, { mode: 0o600 });
  }
  await supabase(`/storage/v1/object/${encodeURIComponent(SUPABASE_BUCKET)}/${storagePath(name)}`, {
    method: 'POST', headers: { 'Content-Type': mimeType, 'x-upsert': 'true' }, body: file
  });
}
async function readPrivateFile(name) {
  if (!remoteConfigured) {
    const uploadsPath = path.join(process.env.INTERNSHIP_DATA_DIR || ROOT, 'uploads');
    return fs.promises.readFile(path.join(uploadsPath, name));
  }
  return supabase(`/storage/v1/object/${encodeURIComponent(SUPABASE_BUCKET)}/${storagePath(name)}`, { method: 'GET', headers: {} });
}
async function deletePrivateFile(name) {
  if (!name) return;
  if (!remoteConfigured) {
    const uploadsPath = path.join(process.env.INTERNSHIP_DATA_DIR || ROOT, 'uploads');
    return fs.promises.rm(path.join(uploadsPath, name), { force: true });
  }
  try {
    await supabase(`/storage/v1/object/${encodeURIComponent(SUPABASE_BUCKET)}/${storagePath(name)}`, { method: 'DELETE' });
  } catch (error) {
    if (!String(error.message || '').includes('SUPABASE_HTTP_404')) throw error;
  }
}
const saveResume = (name, file) => savePrivateFile(name, file, 'application/pdf');
const readResume = readPrivateFile;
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
  if (!item) return '';
  try { return decodeURIComponent(item.slice(name.length + 1)); }
  catch { return ''; }
}
function actorFor(req, data) {
  const token = cookie(req, 'internship_session');
  if (!token) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const session = data.sessions.find(s => s.tokenHash === hash && s.expiresAt > Date.now());
  if (!session) return null;
  if (session.role === 'student') return { role: 'student', user: data.students.find(s => s.id === session.userId) || null };
  if (session.role === 'admin') return { role: 'admin', user: { id: 'admin', name: 'ผู้ดูแลระบบ', email: process.env.INTERNSHIP_ADMIN_EMAIL || '' } };
  const comp = data.companies.find(c => c.id === session.companyId) || null;
  if (!comp || comp.status === 'suspended') return null;
  return { role: 'company', user: comp };
}
function setSession(req, token) {
  const secure = String(req.headers?.['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
  return `internship_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}`;
}
function passwordHash(password, salt) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(key.toString('hex'))));
}
async function passwordMatches(user, password) {
  if (!user || !/^[a-f0-9]{32,128}$/i.test(String(user.passwordSalt || '')) || !/^[a-f0-9]{128}$/i.test(String(user.passwordHash || ''))) return false;
  const candidate = Buffer.from(await passwordHash(password, user.passwordSalt), 'hex');
  const stored = Buffer.from(user.passwordHash, 'hex');
  return stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate);
}
function safeUser(user) { const { passwordSalt, passwordHash: _passwordHash, profileImage: _profileImage, profileImageFile: _profileImageFile, profileImageMime: _profileImageMime, ...safe } = user; return safe; }
function studentProfileView(student) {
  const v = student.profileImageUpdatedAt || 1;
  return { ...safeUser(student), profileImageUrl: student.profileImageFile ? `/api/internships?action=student-profile-image&v=${v}` : '' };
}
function newToken(data, req, role, idKey, value) {
  const token = crypto.randomBytes(32).toString('base64url');
  data.sessions.push({ role, [idKey]: value, tokenHash: crypto.createHash('sha256').update(token).digest('hex'), expiresAt: Date.now() + 14 * 86400000 });
  return setSession(req, token);
}
const publicPost = p => ({ id: p.id, companyName: p.companyName, title: p.title, category: p.category, location: p.location, workMode: p.workMode, allowance: p.allowance, description: p.description, requirements: p.requirements, openings: p.openings, dueDate: p.dueDate, createdAt: p.createdAt });
function getOpenPosts(data) {
  const today = todayISO();
  const suspendedIds = new Set(data.companies.filter(c => c.status === 'suspended').map(c => c.id));
  return data.posts
    .filter(p => p.status === 'open' && !suspendedIds.has(p.companyId) && (!p.dueDate || p.dueDate >= today))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(publicPost);
}
function getStudentSavedPosts(data, student) {
  const suspendedIds = new Set(data.companies.filter(c => c.status === 'suspended').map(c => c.id));
  const postMap = new Map(data.posts.map(p => [p.id, p]));
  return (student.savedPostIds || [])
    .map(pid => postMap.get(pid))
    .filter(p => p && p.status === 'open' && !suspendedIds.has(p.companyId))
    .map(publicPost);
}
function getStudentApplications(data, student) {
  const postMap = new Map(data.posts.map(p => [p.id, p]));
  return data.applications
    .filter(a => a.studentId === student.id)
    .map(a => ({ id: a.id, postId: a.postId, status: a.status, interviewAt: a.interviewAt || '', createdAt: a.createdAt, post: publicPost(postMap.get(a.postId) || {}) }));
}
function getCompanyWorkspace(data, company) {
  const appsByPost = new Map();
  for (const a of data.applications) {
    if (a.companyId !== company.id) continue;
    let list = appsByPost.get(a.postId);
    if (!list) { list = []; appsByPost.set(a.postId, list); }
    list.push({ id: a.id, name: a.name, email: a.email, major: a.major, year: a.year, note: a.note, portfolioUrl: a.portfolioUrl, resumeName: a.resumeName, appliedAt: a.createdAt, status: a.status, interviewAt: a.interviewAt || '' });
  }
  const posts = data.posts.filter(p => p.companyId === company.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    company: safeUser(company),
    posts: posts.map(p => ({ ...publicPost(p), status: p.status, applicants: appsByPost.get(p.id) || [] }))
  };
}
function getAdminDashboard(data) {
  const appCounts = new Map();
  for (const a of data.applications) appCounts.set(a.postId, (appCounts.get(a.postId) || 0) + 1);
  return {
    counts: {
      companies: data.companies.length,
      students: data.students.length,
      posts: data.posts.length,
      openPosts: data.posts.filter(p => p.status === 'open').length,
      applications: data.applications.length,
      pendingPosts: data.posts.filter(p => p.status === 'pending').length
    },
    companies: data.companies.map(safeUser),
    posts: data.posts.map(p => ({ ...publicPost(p), status: p.status, companyId: p.companyId, applicationCount: appCounts.get(p.id) || 0 })),
    students: data.students.map(safeUser)
  };
}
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

async function handleRequest(req, res, url, action) {
  const data = await load();
  if (req.method === 'GET' && action === 'list') {
    return send(res, 200, { posts: getOpenPosts(data) });
  }
  if (req.method === 'GET' && action === 'bootstrap') {
    const actor = actorFor(req, data);
    const posts = getOpenPosts(data);
    if (!actor?.user) return send(res, 200, { posts, role: null });
    if (actor.role === 'student') {
      return send(res, 200, {
        posts,
        role: 'student',
        student: studentProfileView(actor.user),
        savedPosts: getStudentSavedPosts(data, actor.user),
        applications: getStudentApplications(data, actor.user)
      });
    }
    if (actor.role === 'company') {
      const workspace = getCompanyWorkspace(data, actor.user);
      return send(res, 200, { posts, role: 'company', company: workspace.company, workspace });
    }
    return send(res, 200, { posts, role: 'admin', adminData: getAdminDashboard(data) });
  }
  if (req.method === 'POST' && action === 'student-register') {
    const b = await body(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    const name = String(b.name || '').trim();
    if (name.length < 2 || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200 || password.length < 10 || password.length > 200) return fail(res, 400, 'INVALID_REGISTRATION', 'กรอกชื่อ อีเมล และรหัสผ่านอย่างน้อย 10 ตัวอักษรให้ครบ');
    if (data.students.some(s => s.email === email) || data.companies.some(c => c.email === email)) return fail(res, 409, 'EMAIL_EXISTS', 'อีเมลนี้มีบัญชีแล้ว');
    const salt = crypto.randomBytes(16).toString('hex');
    const student = { id: id(), name, email, passwordSalt: salt, passwordHash: await passwordHash(password, salt), major: '', year: '', university: '', bio: '', skills: [], portfolioUrl: '', savedPostIds: [], createdAt: new Date().toISOString() };
    data.students.push(student);
    const cookieHeader = newToken(data, req, 'student', 'userId', student.id);
    await save(data);
    return send(res, 201, { student: studentProfileView(student) }, { 'Set-Cookie': cookieHeader });
  }
  if (req.method === 'POST' && action === 'student-login') {
    const b = await body(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    const student = data.students.find(s => s.email === email);
    const matches = await passwordMatches(student, password);
    if (!matches) return fail(res, 401, 'LOGIN_FAILED', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชีนี้ยังไม่เคยสมัคร');
    data.sessions = data.sessions.filter(s => s.userId !== student.id);
    const cookieHeader = newToken(data, req, 'student', 'userId', student.id);
    await save(data);
    return send(res, 200, { student: studentProfileView(student) }, { 'Set-Cookie': cookieHeader });
  }
  if (req.method === 'POST' && action === 'admin-login') {
    const b = await body(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    const adminEmail = String(process.env.INTERNSHIP_ADMIN_EMAIL || '').trim().toLowerCase();
    const adminPassword = String(process.env.INTERNSHIP_ADMIN_PASSWORD || '');
    if (!adminEmail || !adminPassword) return fail(res, 503, 'ADMIN_NOT_CONFIGURED', 'ต้องตั้งค่า INTERNSHIP_ADMIN_EMAIL และ INTERNSHIP_ADMIN_PASSWORD ใน Environment Variables ก่อน');
    if (email !== adminEmail || !crypto.timingSafeEqual(Buffer.from(crypto.createHash('sha256').update(password).digest()), Buffer.from(crypto.createHash('sha256').update(adminPassword).digest()))) return fail(res, 401, 'LOGIN_FAILED', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
    data.sessions = data.sessions.filter(s => s.role !== 'admin');
    const cookieHeader = newToken(data, req, 'admin', 'userId', 'admin');
    await save(data);
    return send(res, 200, { user: { id: 'admin', name: 'ผู้ดูแลระบบ', email: adminEmail } }, { 'Set-Cookie': cookieHeader });
  }
  if (req.method === 'POST' && action === 'register') {
    const b = await body(req), email = String(b.email || '').trim().toLowerCase();
    const companyName = String(b.companyName || '').trim(), password = String(b.password || '');
    if (companyName.length < 2 || companyName.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200 || password.length < 10 || password.length > 200) return fail(res, 400, 'INVALID_REGISTRATION', 'กรอกชื่อบริษัท อีเมล และรหัสผ่านอย่างน้อย 10 ตัวอักษรให้ครบ');
    if (data.companies.some(c => c.email === email) || data.students.some(s => s.email === email)) return fail(res, 409, 'EMAIL_EXISTS', 'อีเมลนี้มีบัญชีแล้ว');
    const passwordSalt = crypto.randomBytes(16).toString('hex');
    const hash = await passwordHash(password, passwordSalt);
    const company = { id: id(), name: companyName, email, passwordSalt, passwordHash: hash, status: 'active', website: '', description: '', createdAt: new Date().toISOString() };
    data.companies.push(company);
    const cookieHeader = newToken(data, req, 'company', 'companyId', company.id);
    await save(data);
    return send(res, 201, { company: { id: company.id, name: company.name, email: company.email } }, { 'Set-Cookie': cookieHeader });
  }
  if (req.method === 'POST' && action === 'login') {
    const b = await body(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    const company = data.companies.find(c => c.email === email);
    const matches = await passwordMatches(company, password);
    if (!matches || company.status === 'suspended') return fail(res, 401, 'LOGIN_FAILED', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับ');
    data.sessions = data.sessions.filter(s => s.companyId !== company.id);
    const cookieHeader = newToken(data, req, 'company', 'companyId', company.id);
    await save(data);
    return send(res, 200, { company: { id: company.id, name: company.name, email: company.email } }, { 'Set-Cookie': cookieHeader });
  }
  if (req.method === 'POST' && action === 'logout') {
    const token = cookie(req, 'internship_session'), hash = crypto.createHash('sha256').update(token).digest('hex');
    data.sessions = data.sessions.filter(s => s.tokenHash !== hash); await save(data);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'internship_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  }
  const actor = actorFor(req, data);
  const company = actor?.role === 'company' ? actor.user : null;
  const student = actor?.role === 'student' ? actor.user : null;
  const isAdmin = actor?.role === 'admin';
  if (req.method === 'GET' && action === 'me') return actor?.user ? send(res, 200, { role: actor.role, user: actor.role === 'student' ? studentProfileView(actor.user) : safeUser(actor.user), company: actor.role === 'company' ? safeUser(actor.user) : undefined, student: actor.role === 'student' ? studentProfileView(actor.user) : undefined }) : fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ');
  if (action.startsWith('student-') && action !== 'student-register' && action !== 'student-login') {
    if (!student) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบนักศึกษา');
    if (req.method === 'GET' && action === 'student-profile') return send(res, 200, { student: studentProfileView(student) });
    if (req.method === 'GET' && action === 'student-profile-image') {
      if (!student.profileImageFile) return fail(res, 404, 'PROFILE_IMAGE_NOT_FOUND', 'ยังไม่มีรูปโปรไฟล์');
      const image = await readPrivateFile(student.profileImageFile);
      res.statusCode = 200; res.setHeader('Content-Type', student.profileImageMime || 'image/jpeg'); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Disposition', 'inline; filename="profile-image"'); return res.end(image);
    }
    if (req.method === 'POST' && action === 'student-profile') {
      const b = await body(req), name = String(b.name || '').trim(), major = String(b.major || '').trim(), year = String(b.year || '').trim();
      if (name.length < 2 || name.length > 120 || major.length > 140 || year.length > 40) return fail(res, 400, 'INVALID_PROFILE', 'กรุณาตรวจชื่อและข้อมูลโปรไฟล์');
      const portfolioUrl = String(b.portfolioUrl || '').trim();
      if (portfolioUrl && !/^https:\/\//i.test(portfolioUrl)) return fail(res, 400, 'INVALID_URL', 'ลิงก์ Portfolio ต้องขึ้นต้นด้วย https://');
      let profileImageFile = student.profileImageFile || '', profileImageMime = student.profileImageMime || '', profileImageUpdatedAt = student.profileImageUpdatedAt || 0;
      if (Object.hasOwn(b, 'profileImage')) {
        const profileImage = String(b.profileImage || '');
        if (profileImage) {
          const match = profileImage.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
          if (!match) return fail(res, 400, 'INVALID_PROFILE_IMAGE', 'รูปโปรไฟล์รองรับ PNG, JPG หรือ WebP เท่านั้น');
          const bytes = Buffer.from(match[2], 'base64'), mime = match[1];
          const validImage = mime === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : mime === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
          if (!validImage || bytes.length > MAX_PROFILE_IMAGE_BYTES) return fail(res, 413, 'INVALID_PROFILE_IMAGE', 'ไฟล์รูปไม่ถูกต้องหรือมีขนาดเกิน 1.5 MB');
          const extension = mime === 'jpeg' ? 'jpg' : mime;
          profileImageFile = `avatars/${student.id}.${extension}`; profileImageMime = `image/${mime}`; profileImageUpdatedAt = Date.now();
          await savePrivateFile(profileImageFile, bytes, profileImageMime);
        } else {
          profileImageFile = ''; profileImageMime = ''; profileImageUpdatedAt = 0;
        }
      }
      const previousFile = student.profileImageFile || '';
      Object.assign(student, { name, major, year, university: String(b.university || '').trim().slice(0, 160), bio: String(b.bio || '').trim().slice(0, 2000), skills: String(b.skills || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 30), portfolioUrl: portfolioUrl.slice(0, 500), profileImageFile, profileImageMime, profileImageUpdatedAt });
      await save(data);
      if (previousFile && previousFile !== profileImageFile) await deletePrivateFile(previousFile);
      return send(res, 200, { student: studentProfileView(student) });
    }
    if (req.method === 'POST' && action === 'student-saved') {
      const b = await body(req), postId = String(b.postId || '');
      if (b.saved === false) student.savedPostIds = (student.savedPostIds || []).filter(pid => pid !== postId);
      else if (data.posts.some(p => p.id === postId && p.status === 'open') && !(student.savedPostIds || []).includes(postId)) {
        if (!Array.isArray(student.savedPostIds)) student.savedPostIds = [];
        student.savedPostIds.push(postId);
      }
      await save(data); return send(res, 200, { savedPostIds: student.savedPostIds || [] });
    }
    if (req.method === 'GET' && action === 'student-saved') return send(res, 200, { posts: getStudentSavedPosts(data, student) });
    if (req.method === 'GET' && action === 'student-applications') return send(res, 200, { applications: getStudentApplications(data, student) });
    return fail(res, 405, 'METHOD_OR_ACTION', 'ไม่รองรับคำขอนี้');
  }
  if (action.startsWith('admin-') && action !== 'admin-login') {
    if (!isAdmin) return fail(res, 401, 'ADMIN_REQUIRED', 'กรุณาเข้าสู่ระบบผู้ดูแลระบบ');
    if (req.method === 'GET' && action === 'admin-dashboard') return send(res, 200, getAdminDashboard(data));
    if (req.method === 'POST' && action === 'admin-moderate-post') { const b = await body(req), post = data.posts.find(p => p.id === String(b.postId || '')); if (!post || !['open', 'closed', 'rejected'].includes(b.status)) return fail(res, 400, 'INVALID_STATUS', 'ไม่พบประกาศหรือสถานะไม่ถูกต้อง'); post.status = b.status; await save(data); return send(res, 200, { ok: true }); }
    if (req.method === 'POST' && action === 'admin-company-status') { const b = await body(req), c = data.companies.find(x => x.id === String(b.companyId || '')); if (!c || !['active', 'suspended'].includes(b.status)) return fail(res, 400, 'INVALID_STATUS', 'ไม่พบบริษัทหรือสถานะไม่ถูกต้อง'); c.status = b.status; await save(data); return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && action === 'admin-reports-csv') {
      const csv = [
        'kind,id,name_or_title,email_or_status,created_at',
        ...data.companies.map(c => ['company', c.id, c.name, c.email, c.createdAt].map(csvCell).join(',')),
        ...data.students.map(s => ['student', s.id, s.name, s.email, s.createdAt].map(csvCell).join(',')),
        ...data.posts.map(p => ['post', p.id, p.title, p.status, p.createdAt].map(csvCell).join(',')),
        ...data.applications.map(a => ['application', a.id, a.name, a.status, a.createdAt].map(csvCell).join(','))
      ].join('\r\n');
      res.statusCode = 200; res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="internship-report.csv"'); res.setHeader('Cache-Control', 'no-store'); return res.end('\uFEFF' + csv);
    }
    return fail(res, 405, 'METHOD_OR_ACTION', 'ไม่รองรับคำขอนี้');
  }
  if (req.method === 'POST' && action === 'company-profile') {
    if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
    const b = await body(req), name = String(b.name || '').trim(), website = String(b.website || '').trim();
    if (name.length < 2 || name.length > 120) return fail(res, 400, 'INVALID_PROFILE', 'ชื่อบริษัทต้องมี 2–120 ตัวอักษร');
    if (website && !/^https:\/\//i.test(website)) return fail(res, 400, 'INVALID_URL', 'ลิงก์เว็บไซต์ต้องขึ้นต้นด้วย https://');
    company.name = name; company.website = website.slice(0, 300); company.description = String(b.description || '').trim().slice(0, 2000);
    for (const post of data.posts) if (post.companyId === company.id) post.companyName = name;
    await save(data); return send(res, 200, { company: safeUser(company) });
  }
  if (req.method === 'GET' && action === 'company') {
    if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
    return send(res, 200, getCompanyWorkspace(data, company));
  }
  if (req.method === 'POST' && action === 'post') {
    if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
    const b = await body(req), title = String(b.title || '').trim(), category = String(b.category || '').trim(), location = String(b.location || '').trim();
    const description = String(b.description || '').trim(), requirements = String(b.requirements || '').trim();
    if (title.length < 4 || title.length > 140 || category.length < 2 || location.length < 2 || description.length < 20 || description.length > 6000 || requirements.length > 3000) return fail(res, 400, 'INVALID_POST', 'กรอกตำแหน่ง สาขา สถานที่ และรายละเอียดงานให้ครบ (รายละเอียดอย่างน้อย 20 ตัวอักษร)');
    const dueDate = String(b.dueDate || '').trim();
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || dueDate < todayISO())) return fail(res, 400, 'INVALID_DATE', 'วันปิดรับสมัครต้องเป็นวันที่ในอนาคต');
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
    if (!student) return fail(res, 401, 'STUDENT_LOGIN_REQUIRED', 'เข้าสู่ระบบหรือสมัครบัญชีนักศึกษาก่อนส่งใบสมัคร');
    const b = await body(req), today = todayISO();
    const post = data.posts.find(p => p.id === String(b.postId || '') && p.status === 'open' && !data.companies.find(c => c.id === p.companyId && c.status === 'suspended') && (!p.dueDate || p.dueDate >= today));
    if (!post) return fail(res, 404, 'POST_NOT_FOUND', 'ประกาศนี้ปิดรับสมัคร หมดเขต หรือไม่พบตำแหน่ง');
    const name = String(b.name || '').trim(), email = String(b.email || '').trim().toLowerCase(), major = String(b.major || '').trim(), year = String(b.year || '').trim();
    if (name.length < 2 || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || major.length < 2 || year.length > 40) return fail(res, 400, 'INVALID_APPLICATION', 'กรอกชื่อ อีเมล และคณะ/สาขาให้ครบ');
    const portfolioUrl = String(b.portfolioUrl || '').trim();
    if (portfolioUrl && !/^https:\/\//i.test(portfolioUrl)) return fail(res, 400, 'INVALID_URL', 'ลิงก์ Portfolio ต้องขึ้นต้นด้วย https://');
    if (data.applications.some(a => a.postId === post.id && (a.studentId === student.id || a.email === email))) return fail(res, 409, 'ALREADY_APPLIED', 'บัญชีนี้สมัครตำแหน่งนี้แล้ว');
    const encoded = String(b.resumeData || ''), match = encoded.match(/^data:(?:application\/pdf|application\/octet-stream|);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) return fail(res, 400, 'INVALID_RESUME', 'กรุณาแนบเรซูเม่ไฟล์ PDF');
    const file = Buffer.from(match[1], 'base64');
    if (file.length < 8 || file.length > MAX_CV_BYTES || file.subarray(0, 5).toString() !== '%PDF-') return fail(res, 413, 'INVALID_RESUME', 'ไฟล์ PDF ไม่ถูกต้องหรือใหญ่เกิน 2.5 MB');
    const resumeId = `${id()}.pdf`; await saveResume(resumeId, file);
    const application = { id: id(), studentId: student.id, postId: post.id, companyId: post.companyId, name, email, major, year, note: String(b.note || '').trim().slice(0, 2000), portfolioUrl: portfolioUrl.slice(0, 500), resumeFile: resumeId, resumeName: String(b.resumeName || 'resume.pdf').replace(/[\\/\r\n]/g, '_').slice(0, 150), createdAt: new Date().toISOString(), status: 'ใหม่', interviewAt: '' };
    data.applications.push(application); await save(data); return send(res, 201, { ok: true, applicationId: application.id });
  }
  if (req.method === 'POST' && action === 'status') {
    if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
    const b = await body(req), app = data.applications.find(a => a.id === String(b.applicationId || '') && a.companyId === company.id);
    const allowed = ['ใหม่', 'กำลังพิจารณา', 'นัดสัมภาษณ์', 'ผ่านการคัดเลือก', 'ไม่ผ่านการคัดเลือก'];
    if (!app || !allowed.includes(b.status)) return fail(res, 400, 'INVALID_STATUS', 'ไม่พบใบสมัครหรือสถานะไม่ถูกต้อง');
    app.status = b.status; await save(data); return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && action === 'interview') {
    if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
    const b = await body(req), app = data.applications.find(a => a.id === String(b.applicationId || '') && a.companyId === company.id), at = String(b.interviewAt || '');
    if (!app || !Number.isFinite(Date.parse(at)) || Date.parse(at) < Date.now() || at.length > 40) return fail(res, 400, 'INVALID_INTERVIEW', 'เลือกวันและเวลาสัมภาษณ์ในอนาคต');
    app.interviewAt = new Date(at).toISOString(); app.status = 'นัดสัมภาษณ์'; await save(data); return send(res, 200, { ok: true });
  }
  if (req.method === 'GET' && action === 'resume') {
    if (!company) return fail(res, 401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบบริษัท');
    const app = data.applications.find(a => a.id === String(req.query?.id || url.searchParams.get('id') || '') && a.companyId === company.id);
    if (!app) return fail(res, 404, 'NOT_FOUND', 'ไม่พบไฟล์เรซูเม่');
    const file = await readResume(app.resumeFile);
    res.statusCode = 200; res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Disposition', `inline; filename="resume.pdf"; filename*=UTF-8''${encodeURIComponent(app.resumeName)}`); return res.end(file);
  }
  return fail(res, 405, 'METHOD_OR_ACTION', 'ไม่รองรับคำขอนี้');
}

module.exports = async function internships(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const action = String(req.query?.action || url.searchParams.get('action') || 'list');
  try {
    if (req.method === 'POST') return await withLocalLock(() => handleRequest(req, res, url, action));
    return await handleRequest(req, res, url, action);
  } catch (error) { return safeError(error, res); }
};
