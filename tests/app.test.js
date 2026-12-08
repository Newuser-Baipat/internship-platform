'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const serverHandler = require('../server');
const { createAppServer } = serverHandler;

function rawGet(urlOrOptions, headers = {}) {
  return new Promise((resolve, reject) => {
    const onRes = res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    };
    const req = typeof urlOrOptions === 'string'
      ? http.request(urlOrOptions, { method: 'GET', headers }, onRes)
      : http.request({ method: 'GET', headers, ...urlOrOptions }, onRes);
    req.on('error', reject);
    req.end();
  });
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  return String(setCookieHeader).split(';')[0];
}

async function api(baseUrl, action, { method = 'GET', body = null, cookie = '', headers = {} } = {}) {
  const res = await fetch(`${baseUrl}/api/internships?action=${encodeURIComponent(action)}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const ct = res.headers.get('content-type') || '';
  let payload;
  if (ct.includes('application/json')) payload = await res.json();
  else if (ct.includes('text/') || ct.includes('csv')) payload = await res.text();
  else payload = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, cookie: extractCookie(res.headers.get('set-cookie')), data: payload };
}

test('internship-platform end-to-end API, static caching, compression, and legacy data compatibility', async (t) => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'internship-test-'));
  const prevDataDir = process.env.INTERNSHIP_DATA_DIR;
  const prevAdminEmail = process.env.INTERNSHIP_ADMIN_EMAIL;
  const prevAdminPassword = process.env.INTERNSHIP_ADMIN_PASSWORD;

  // Seed legacy data.json WITHOUT `students` key (reproduces real crash from .internship-data/data.json)
  await fs.promises.writeFile(
    path.join(tmpDir, 'data.json'),
    JSON.stringify({
      companies: [],
      posts: [],
      applications: [],
      sessions: []
    })
  );

  process.env.INTERNSHIP_DATA_DIR = tmpDir;
  process.env.INTERNSHIP_ADMIN_EMAIL = 'admin@fukdee.test';
  process.env.INTERNSHIP_ADMIN_PASSWORD = 'AdminSuperSecretPassword123!';

  const server = createAppServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    if (prevDataDir === undefined) delete process.env.INTERNSHIP_DATA_DIR; else process.env.INTERNSHIP_DATA_DIR = prevDataDir;
    if (prevAdminEmail === undefined) delete process.env.INTERNSHIP_ADMIN_EMAIL; else process.env.INTERNSHIP_ADMIN_EMAIL = prevAdminEmail;
    if (prevAdminPassword === undefined) delete process.env.INTERNSHIP_ADMIN_PASSWORD; else process.env.INTERNSHIP_ADMIN_PASSWORD = prevAdminPassword;
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });

  await t.test('server default export works as a direct serverless handler (Vercel entrypoint)', async () => {
    assert.equal(typeof serverHandler, 'function');
    const chunks = [];
    const headers = {};
    const mockReq = { url: '/', method: 'GET', headers: {} };
    const mockRes = {
      statusCode: 200,
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      getHeader(k) { return headers[k.toLowerCase()]; },
      end(data) { if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data))); }
    };
    await serverHandler(mockReq, mockRes);
    assert.equal(mockRes.statusCode, 200);
    assert.ok(Buffer.concat(chunks).toString('utf8').includes('internship'));
  });

  await t.test('static assets support gzip, ETag 304, and safe path handling', async () => {
    const htmlRaw = await rawGet(`${baseUrl}/`, { 'Accept-Encoding': 'gzip' });
    assert.equal(htmlRaw.status, 200);
    assert.equal(htmlRaw.headers['content-encoding'], 'gzip');
    const etag = htmlRaw.headers.etag;
    assert.ok(etag, 'ETag should be set');
    assert.ok((htmlRaw.headers['content-type'] || '').includes('text/html'));
    const htmlText = zlib.gunzipSync(htmlRaw.body).toString('utf8');
    assert.ok(htmlText.includes('internship'));
    assert.ok(!htmlText.includes('ฝึกดี'));
    assert.ok(!htmlText.includes('พิมพ์ชนก ใจดี'), 'Should not render hardcoded fake student');

    const notModified = await fetch(`${baseUrl}/`, { headers: { 'If-None-Match': etag } });
    assert.equal(notModified.status, 304);

    const jsRaw = await rawGet(`${baseUrl}/internship-app.js`, { 'Accept-Encoding': 'gzip' });
    assert.equal(jsRaw.status, 200);
    assert.equal(jsRaw.headers['content-encoding'], 'gzip');
    assert.ok(zlib.gunzipSync(jsRaw.body).toString('utf8').includes('bootstrap'));

    const badUrl = await rawGet(`${baseUrl}/%E0%A4%A`);
    assert.equal(badUrl.status, 400);

    const traversal = await rawGet({ hostname: '127.0.0.1', port, path: '/%2e%2e/package.json' });
    assert.ok([403, 404].includes(traversal.status));
    assert.ok(!traversal.body.toString('utf8').includes('"scripts"'));

    const winTraversal = await rawGet({ hostname: '127.0.0.1', port, path: '/%5c..%5cpackage.json' });
    assert.ok([403, 404].includes(winTraversal.status));
    assert.ok(!winTraversal.body.toString('utf8').includes('"scripts"'));
  });

  await t.test('bootstrap works for guest even with legacy data.json missing students array', async () => {
    const res = await api(baseUrl, 'bootstrap');
    assert.equal(res.status, 200);
    assert.equal(res.data.role, null);
    assert.deepEqual(res.data.posts, []);
  });

  let companyCookie = '';
  let postId = '';
  let studentCookie = '';
  let applicationId = '';

  await t.test('company registration, profile validation, and post creation', async () => {
    const reg = await api(baseUrl, 'register', {
      method: 'POST',
      body: { companyName: 'บริษัท ทดสอบ จำกัด', email: 'hr@company.test', password: 'CompanyPassword123!' }
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.cookie.startsWith('internship_session='));
    companyCookie = reg.cookie;

    const badWebsite = await api(baseUrl, 'company-profile', {
      method: 'POST',
      cookie: companyCookie,
      body: { name: 'บริษัท ทดสอบ จำกัด', website: 'http://insecure.example.com', description: 'รายละเอียด' }
    });
    assert.equal(badWebsite.status, 400);
    assert.equal(badWebsite.data.code, 'INVALID_URL');

    const goodProfile = await api(baseUrl, 'company-profile', {
      method: 'POST',
      cookie: companyCookie,
      body: { name: 'บริษัท ทดสอบ จำกัด (มหาชน)', website: 'https://company.test', description: 'พัฒนาซอฟต์แวร์' }
    });
    assert.equal(goodProfile.status, 200);

    const created = await api(baseUrl, 'post', {
      method: 'POST',
      cookie: companyCookie,
      body: {
        title: 'Frontend Developer Intern',
        category: 'เทคโนโลยี',
        location: 'กรุงเทพฯ',
        workMode: 'Hybrid',
        allowance: '8,000 บาท/เดือน',
        openings: 2,
        dueDate: '2028-12-31',
        description: 'ร่วมพัฒนาเว็บแอปพลิเคชันด้วย HTML, CSS และ JavaScript กับทีมวิศวกร',
        requirements: 'กำลังศึกษาชั้นปีที่ 3-4'
      }
    });
    assert.equal(created.status, 201);
    postId = created.data.post.id;
    assert.equal(created.data.post.companyName, 'บริษัท ทดสอบ จำกัด (มหาชน)');
  });

  await t.test('student registration, profile + image upload, save, and apply with PDF', async () => {
    const reg = await api(baseUrl, 'student-register', {
      method: 'POST',
      body: { name: 'สมชาย ใจสู้', email: 'somchai@uni.test', password: 'StudentPassword123!' }
    });
    assert.equal(reg.status, 201);
    studentCookie = reg.cookie;

    // Duplicate email rejected
    const dup = await api(baseUrl, 'student-register', {
      method: 'POST',
      body: { name: 'ซ้ำ', email: 'somchai@uni.test', password: 'StudentPassword123!' }
    });
    assert.equal(dup.status, 409);

    // Update profile + upload PNG avatar
    const prof = await api(baseUrl, 'student-profile', {
      method: 'POST',
      cookie: studentCookie,
      body: {
        name: 'สมชาย ใจสู้',
        university: 'มหาวิทยาลัยทดสอบ',
        major: 'วิทยาการคอมพิวเตอร์',
        year: 'ปี 3',
        skills: 'JavaScript, Node.js',
        bio: 'สนใจฝึกงานด้านเว็บ',
        portfolioUrl: 'https://somchai.dev',
        profileImage: `data:image/png;base64,${PNG_1X1.toString('base64')}`
      }
    });
    assert.equal(prof.status, 200);
    assert.match(prof.data.student.profileImageUrl, /action=student-profile-image&v=\d+/);

    const imgRes = await api(baseUrl, 'student-profile-image', { cookie: studentCookie });
    assert.equal(imgRes.status, 200);
    assert.ok(Buffer.isBuffer(imgRes.data));
    assert.deepEqual(imgRes.data, PNG_1X1);

    // Save job
    const saved = await api(baseUrl, 'student-saved', {
      method: 'POST',
      cookie: studentCookie,
      body: { postId, saved: true }
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data.savedPostIds, [postId]);

    // Apply with non-PDF should fail
    const badApply = await api(baseUrl, 'apply', {
      method: 'POST',
      cookie: studentCookie,
      body: {
        postId,
        name: 'สมชาย ใจสู้',
        email: 'somchai@uni.test',
        major: 'วิทยาการคอมพิวเตอร์',
        year: 'ปี 3',
        resumeName: 'bad.pdf',
        resumeData: `data:application/pdf;base64,${Buffer.from('NOT_A_PDF_FILE').toString('base64')}`
      }
    });
    assert.equal(badApply.status, 413);

    // Apply with valid PDF (also verify octet-stream data URL works)
    const applyRes = await api(baseUrl, 'apply', {
      method: 'POST',
      cookie: studentCookie,
      body: {
        postId,
        name: 'สมชาย ใจสู้',
        email: 'somchai@uni.test',
        major: 'วิทยาการคอมพิวเตอร์',
        year: 'ปี 3',
        portfolioUrl: 'https://somchai.dev',
        note: 'พร้อมเริ่มงานทันที',
        resumeName: 'cv.pdf',
        resumeData: `data:application/octet-stream;base64,${SAMPLE_PDF.toString('base64')}`
      }
    });
    assert.equal(applyRes.status, 201);
    applicationId = applyRes.data.applicationId;

    // Single bootstrap call returns everything for logged-in student
    const boot = await api(baseUrl, 'bootstrap', { cookie: studentCookie });
    assert.equal(boot.status, 200);
    assert.equal(boot.data.role, 'student');
    assert.equal(boot.data.posts.length, 1);
    assert.equal(boot.data.savedPosts.length, 1);
    assert.equal(boot.data.applications.length, 1);
    assert.equal(boot.data.applications[0].postId, postId);
  });

  await t.test('company reviews applicant, reads CV, schedules interview, and closes post', async () => {
    const boot = await api(baseUrl, 'bootstrap', { cookie: companyCookie });
    assert.equal(boot.status, 200);
    assert.equal(boot.data.role, 'company');
    assert.equal(boot.data.workspace.posts[0].applicants.length, 1);

    const resumeRes = await fetch(`${baseUrl}/api/internships?action=resume&id=${encodeURIComponent(applicationId)}`, {
      headers: { Cookie: companyCookie }
    });
    assert.equal(resumeRes.status, 200);
    const pdfBuf = Buffer.from(await resumeRes.arrayBuffer());
    assert.deepEqual(pdfBuf, SAMPLE_PDF);

    // Student cannot read company resume
    const forbiddenResume = await fetch(`${baseUrl}/api/internships?action=resume&id=${encodeURIComponent(applicationId)}`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(forbiddenResume.status, 401);

    const futureIso = new Date(Date.now() + 7 * 86400000).toISOString();
    const interview = await api(baseUrl, 'interview', {
      method: 'POST',
      cookie: companyCookie,
      body: { applicationId, interviewAt: futureIso }
    });
    assert.equal(interview.status, 200);

    const statusUpdate = await api(baseUrl, 'status', {
      method: 'POST',
      cookie: companyCookie,
      body: { applicationId, status: 'ผ่านการคัดเลือก' }
    });
    assert.equal(statusUpdate.status, 200);

    const closed = await api(baseUrl, 'close', {
      method: 'POST',
      cookie: companyCookie,
      body: { postId }
    });
    assert.equal(closed.status, 200);
    const afterClose = await api(baseUrl, 'list');
    assert.equal(afterClose.data.posts.length, 0);
  });

  await t.test('logout and re-login work for both student and company', async () => {
    const outRes = await api(baseUrl, 'logout', { method: 'POST', cookie: studentCookie });
    assert.equal(outRes.status, 200);
    const meAfterOut = await api(baseUrl, 'me', { cookie: studentCookie });
    assert.equal(meAfterOut.status, 401);

    const studentLogin = await api(baseUrl, 'student-login', {
      method: 'POST',
      body: { email: 'somchai@uni.test', password: 'StudentPassword123!' }
    });
    assert.equal(studentLogin.status, 200);
    studentCookie = studentLogin.cookie;
    assert.match(studentLogin.data.student.profileImageUrl, /student-profile-image/);

    const compLogin = await api(baseUrl, 'login', {
      method: 'POST',
      body: { email: 'hr@company.test', password: 'CompanyPassword123!' }
    });
    assert.equal(compLogin.status, 200);
    companyCookie = compLogin.cookie;
  });

  await t.test('admin login, dashboard, moderation, company suspension, and CSV export', async () => {
    const badLogin = await api(baseUrl, 'admin-login', {
      method: 'POST',
      body: { email: 'admin@fukdee.test', password: 'wrong' }
    });
    assert.equal(badLogin.status, 401);

    const login = await api(baseUrl, 'admin-login', {
      method: 'POST',
      body: { email: 'admin@fukdee.test', password: 'AdminSuperSecretPassword123!' }
    });
    assert.equal(login.status, 200);
    const adminCookie = login.cookie;

    const reopen = await api(baseUrl, 'admin-moderate-post', {
      method: 'POST',
      cookie: adminCookie,
      body: { postId, status: 'open' }
    });
    assert.equal(reopen.status, 200);

    const dash = await api(baseUrl, 'admin-dashboard', { cookie: adminCookie });
    assert.equal(dash.status, 200);
    assert.equal(dash.data.counts.companies, 1);
    assert.equal(dash.data.counts.students, 1);
    assert.equal(dash.data.counts.posts, 1);
    assert.equal(dash.data.counts.applications, 1);

    const csvRes = await api(baseUrl, 'admin-reports-csv', { cookie: adminCookie });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.data.includes('สมชาย ใจสู้'));
    assert.ok(csvRes.data.includes('Frontend Developer Intern'));

    const companyId = dash.data.companies[0].id;
    const suspend = await api(baseUrl, 'admin-company-status', {
      method: 'POST',
      cookie: adminCookie,
      body: { companyId, status: 'suspended' }
    });
    assert.equal(suspend.status, 200);

    // Suspended company is excluded from me and bootstrap
    const suspendedMe = await api(baseUrl, 'me', { cookie: companyCookie });
    assert.equal(suspendedMe.status, 401);

    const guestBoot = await api(baseUrl, 'bootstrap');
    assert.equal(guestBoot.data.posts.length, 0, 'Suspended company posts should be hidden');
  });
});
