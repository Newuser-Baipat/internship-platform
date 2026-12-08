'use strict';

(() => {
  const apiPath = '/api/internships';
  const cacheKey = 'fukdee_posts_v1';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const state = {
    posts: [], savedPosts: [], applications: [],
    company: null, student: null, admin: false,
    workspace: null, adminData: null,
    authMode: 'login', authRole: 'student',
    query: '', category: 'ทั้งหมด', location: 'ทุกพื้นที่',
    selectedPost: null, booting: true
  };
  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
    if (Array.isArray(cached)) state.posts = cached;
  } catch {}
  const savePostsCache = posts => {
    try { sessionStorage.setItem(cacheKey, JSON.stringify(posts || [])); } catch {}
  };
  const request = async (action, method = 'GET', body = null) => {
    const response = await fetch(`${apiPath}?action=${encodeURIComponent(action)}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    const type = response.headers.get('content-type') || '';
    if (type.includes('text/csv')) return response.blob();
    const data = type.includes('application/json') ? await response.json() : {};
    if (!response.ok) throw new Error(data.message || 'คำขอไม่สำเร็จ');
    return data;
  };
  const flash = message => { if (typeof window.toast === 'function') window.toast(message); };
  const roleLabel = () => role === 'student' ? 'พื้นที่นักศึกษา' : role === 'company' ? 'พื้นที่บริษัท' : 'ผู้ดูแลระบบ';
  const box = message => `<div class="emptycallout">${esc(message)}</div>`;
  const table = (heads, rows) => `<div style="overflow:auto"><table class="table"><thead><tr>${heads.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows || ''}</tbody></table></div>`;
  const noRows = colspan => `<tr><td colspan="${colspan}" class="empty">ยังไม่มีข้อมูล</td></tr>`;
  const statusText = s => ({ open:'เปิดรับสมัคร', closed:'ปิดรับสมัคร', pending:'รอตรวจสอบ', rejected:'ไม่อนุมัติ', ใหม่:'ใหม่', 'กำลังพิจารณา':'กำลังพิจารณา', 'นัดสัมภาษณ์':'นัดสัมภาษณ์', 'ผ่านการคัดเลือก':'ผ่านการคัดเลือก', 'ไม่ผ่านการคัดเลือก':'ไม่ผ่านการคัดเลือก', active:'ใช้งาน', suspended:'ระงับบัญชี' }[s] || s || '—');
  const statusBadge = s => `<span class="status ${['open','active','ผ่านการคัดเลือก'].includes(s)?'green':['closed','rejected','ไม่ผ่านการคัดเลือก'].includes(s)?'gray':''}">${esc(statusText(s))}</span>`;
  const studentAvatar = s => s?.profileImageUrl ? `<img src="${esc(s.profileImageUrl)}" alt="รูปโปรไฟล์ ${esc(s.name)}">` : esc(s?.name?.slice(0,1)||'น');
  const localDatetimeValue = iso => {
    if (!iso) return '';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const appliedPostIds = () => new Set(state.applications.map(a => a.postId || a.post?.id).filter(Boolean));
  const job = (p, showSave = true) => {
    const applied = state.student && appliedPostIds().has(p.id);
    const savedOn = state.student && state.student.savedPostIds?.includes(p.id);
    return `<article class="job"><div class="companylogo">✳</div><div><h4>${esc(p.title)}</h4><div class="sub">${esc(p.companyName)} · ${esc(p.location)} · ${esc(p.workMode)}</div><div class="jobmeta"><span class="tag">${esc(p.category)}</span><span class="tag">${esc(p.allowance || 'ค่าตอบแทนตามตกลง')}</span><span class="tag">${esc(p.openings || 1)} อัตรา</span></div><div class="sub" style="margin-top:6px">${esc(p.description || '')}</div></div><div class="tail">${p.dueDate?`<span class="filehint">ปิดรับ ${esc(p.dueDate)}</span>`:''}${showSave && state.student?`<button class="bookmark ${savedOn?'saved':''}" onclick="toggleSave('${esc(p.id)}')" aria-label="บันทึกงาน">${savedOn?'♥':'♡'}</button>`:''}${applied?`<button class="btn secondary" onclick="navigate('applications')">สมัครแล้ว ✓</button>`:`<button class="btn primary" onclick="openApplication('${esc(p.id)}')">สมัครงาน</button>`}</div></article>`;
  };
  const shellHeader = (title, desc, action='') => `<div class="pagehead"><div><div class="eyebrow">${roleLabel()}</div><h1>${title}</h1><div class="desc">${desc}</div></div><div class="actions">${action}</div></div>`;
  const menu = {
    student:[['home','⌂','หน้าหลัก'],['jobs','⌕','หาที่ฝึกงาน'],['saved','♡','งานที่บันทึก'],['applications','▤','ใบสมัครของฉัน'],['profile','◉','โปรไฟล์'],['prep','✦','เตรียมตัวสมัคร']],
    company:[['home','⌂','ภาพรวมบริษัท'],['post','＋','ประกาศรับสมัคร'],['candidates','♙','ผู้สมัคร'],['interviews','◷','ตารางสัมภาษณ์'],['company','▣','โปรไฟล์บริษัท']],
    admin:[['home','▦','ภาพรวมระบบ'],['companies','▣','จัดการบริษัท'],['students','♙','จัดการนักศึกษา'],['moderation','⚑','ตรวจประกาศ'],['reports','▤','รายงานระบบ']]
  };
  const headings = { home:'หน้าหลัก', auth:'เข้าสู่ระบบ / สมัคร', jobs:'หาที่ฝึกงาน', saved:'งานที่บันทึก', applications:'ใบสมัครของฉัน', profile:'โปรไฟล์', prep:'เตรียมตัวสมัคร', apply:'ส่งใบสมัคร', post:'ประกาศรับสมัคร', candidates:'ผู้สมัคร', interviews:'ตารางสัมภาษณ์', company:'โปรไฟล์บริษัท', companies:'จัดการบริษัท', students:'จัดการนักศึกษา', moderation:'ตรวจประกาศ', reports:'รายงานระบบ' };
  const setNav = () => {
    document.querySelector('#nav').innerHTML = menu[role].map(([key, icon, label]) => `<button class="${page===key?'active':''}" onclick="navigate('${key}')"><span class="ico">${icon}</span>${label}${key==='applications'&&state.applications.length?`<span class="count">${state.applications.length}</span>`:''}</button>`).join('');
    const help = document.querySelector('#side-help');
    if (help) {
      if (role === 'company') help.innerHTML = `<b>หาคนที่ใช่ไวขึ้น</b><p>ระบุรายละเอียดงานและเบี้ยเลี้ยงให้ชัดเจน</p><button onclick="go('post')">＋ สร้างประกาศใหม่</button>`;
      else if (role === 'admin') help.innerHTML = `<b>ดูแลคุณภาพระบบ</b><p>ตรวจสอบประกาศและรายงานประจำวัน</p><button onclick="go('moderation')">⚑ ตรวจประกาศ</button>`;
      else help.innerHTML = `<b>พร้อมเริ่มต้นหรือยัง?</b><p>ทำโปรไฟล์ให้ครบ แล้วให้บริษัทเห็นตัวตนของคุณ</p><button onclick="go('profile')">✨ เติมโปรไฟล์ให้ปัง</button>`;
    }
    const notifyBtn = document.querySelector('#notify-btn');
    if (notifyBtn) {
      const hasInterviews = role === 'student' && state.applications.some(a => a.interviewAt);
      const hasNewApps = role === 'company' && (state.workspace?.posts || []).some(p => (p.applicants || []).some(a => a.status === 'ใหม่'));
      notifyBtn.innerHTML = hasInterviews || hasNewApps ? '🔔<i class="dot"></i>' : '🔔';
      notifyBtn.onclick = () => {
        if (hasInterviews) navigate('applications');
        else if (hasNewApps) navigate('candidates');
        else toast('ไม่มีการแจ้งเตือนใหม่');
      };
    }
    const user = document.querySelector('.user');
    if (user) user.innerHTML = state.student ? `<div class="avatar">${studentAvatar(state.student)}</div><div><b>${esc(state.student.name)}</b><small>${esc(state.student.major||'นักศึกษา')} ${esc(state.student.year||'')}</small></div>` : state.company ? `<div class="avatar">${esc(state.company.name?.slice(0,1)||'บ')}</div><div><b>${esc(state.company.name)}</b><small>บัญชีบริษัท</small></div>` : state.admin ? `<div class="avatar">A</div><div><b>ผู้ดูแลระบบ</b><small>Admin</small></div>` : `<div class="avatar">?</div><div><b>ผู้เยี่ยมชม</b><small><button class="link" onclick="openAuth('${esc(role)}')">เข้าสู่ระบบ / สมัคร</button></small></div>`;
  };
  const authPage = () => {
    const isRegister = state.authMode === 'register' && state.authRole !== 'admin';
    const roleName = state.authRole === 'company' ? 'บริษัท' : state.authRole === 'admin' ? 'ผู้ดูแลระบบ' : 'นักศึกษา';
    return `${shellHeader(`เข้าสู่ระบบ${roleName}`, state.authRole==='admin'?'การเข้าใช้งานสำหรับผู้ดูแลระบบที่กำหนดค่าไว้เท่านั้น':'เข้าสู่ระบบเพื่อบันทึกงาน ติดตามใบสมัคร และจัดการบัญชี')}
      <section class="panel authbox"><div class="authswitch">${['student','company','admin'].map(r=>`<button type="button" class="${state.authRole===r?'active':''}" onclick="openAuth('${r}')">${r==='student'?'นักศึกษา':r==='company'?'บริษัท':'แอดมิน'}</button>`).join('')}</div>
      ${state.authRole!=='admin'?`<div class="authswitch"><button type="button" class="${isRegister?'active':''}" onclick="setAuthMode('register')">สมัครบัญชี</button><button type="button" class="${!isRegister?'active':''}" onclick="setAuthMode('login')">เข้าสู่ระบบ</button></div>`:''}
      <form class="formgrid" onsubmit="submitAuth(event)">${isRegister&&state.authRole==='company'?`<label class="field full">ชื่อบริษัท<input name="companyName" required minlength="2" maxlength="120"></label>`:''}${isRegister&&state.authRole==='student'?`<label class="field full">ชื่อ-นามสกุล<input name="name" required minlength="2" maxlength="120" autocomplete="name"></label>`:''}<label class="field full">อีเมล<input name="email" type="email" required autocomplete="email"></label><label class="field full">รหัสผ่าน<input name="password" type="password" required minlength="${isRegister?'10':'1'}" autocomplete="${isRegister?'new-password':'current-password'}"></label><div class="field full"><button class="btn primary" type="submit">${isRegister?'สร้างบัญชี':'เข้าสู่ระบบ'}</button><div id="auth-message" class="errorline" aria-live="polite"></div></div></form>${state.authRole==='admin'?box('บัญชีผู้ดูแลระบบต้องตั้งค่า INTERNSHIP_ADMIN_EMAIL และ INTERNSHIP_ADMIN_PASSWORD ใน Environment Variables โดยห้ามใช้รหัสผ่านร่วมกับบัญชีทั่วไป'):''}</section>`;
  };
  const studentHome = () => {
    const open = state.posts.length
      ? state.posts.slice(0, 3).map(p => job(p)).join('')
      : state.booting
        ? '<div class="skel"></div><div class="skel"></div><div class="skel"></div>'
        : box('ยังไม่มีประกาศเปิดรับสมัคร ลองกลับมาดูใหม่ภายหลัง');
    return `${shellHeader(state.student?`สวัสดี ${esc(state.student.name)} 👋`:'เริ่มค้นหาที่ฝึกงานของคุณ',state.student?'ติดตามประกาศและใบสมัครได้จากบัญชีนี้':'เลือกดูงานได้โดยไม่ต้องเข้าสู่ระบบ สมัครบัญชีเมื่อต้องการบันทึกหรือสมัครงาน',`<button class="btn primary" onclick="navigate('jobs')">ค้นหางาน</button>${state.student?'<button class="btn secondary" onclick="logout()">ออกจากระบบ</button>':'<button class="btn secondary" onclick="openAuth(\'student\')">เข้าสู่ระบบ / สมัคร</button>'}`)}
      <div class="stats">${[[state.posts.length,'งานที่เปิดรับ'],[state.applications.length,'ใบสมัครของฉัน'],[state.student?.savedPostIds?.length||0,'งานที่บันทึก'],[state.student?.major||'—','สาขาวิชา']].map(x=>`<div class="stat"><i>✦</i><div><b style="font-size:15px">${esc(x[0])}</b><small>${esc(x[1])}</small></div></div>`).join('')}</div><section class="panel"><div class="panelhead"><div><h3>ประกาศงานล่าสุด</h3><p>ตำแหน่งจากบริษัทที่ลงทะเบียนในระบบ</p></div><button class="link" onclick="navigate('jobs')">ดูทั้งหมด →</button></div><div class="joblist">${open}</div></section>`;
  };
  const filteredPosts = () => {
    const q = state.query.trim().toLowerCase();
    return state.posts.filter(p =>
      (state.category === 'ทั้งหมด' || p.category === state.category) &&
      (state.location === 'ทุกพื้นที่' || (state.location === 'ทำงานทางไกล' ? p.workMode === 'Remote' : String(p.location || '').toLowerCase().includes(state.location.toLowerCase()))) &&
      (!q || `${p.title} ${p.companyName} ${p.category} ${p.location} ${p.workMode} ${p.description} ${p.requirements}`.toLowerCase().includes(q))
    );
  };
  const renderFilteredJobsBody = filtered => filtered.map(p => job(p)).join('') || '<div class="panel empty">ไม่พบตำแหน่งงาน ลองเปลี่ยนคำค้นหาหรือตัวกรอง</div>';
  const jobsPage = () => {
    const cats = ['ทั้งหมด',...new Set(state.posts.map(p=>p.category).filter(Boolean))];
    const locs = ['ทุกพื้นที่', ...new Set(['กรุงเทพฯ', 'ทำงานทางไกล', ...state.posts.map(p => p.location).filter(Boolean)])];
    const filtered = filteredPosts();
    return `${shellHeader('งานฝึกงานที่เปิดรับ','ค้นหาจากประกาศจริงที่ยังไม่หมดเขตรับสมัคร')}<div class="filters"><input placeholder="ชื่อตำแหน่ง บริษัท ทักษะ หรือรายละเอียด" value="${esc(state.query)}" oninput="setJobFilter('query',this.value)"><select aria-label="หมวดหมู่" onchange="setJobFilter('category',this.value)">${cats.map(c=>`<option value="${esc(c)}" ${c===state.category?'selected':''}>${esc(c)}</option>`).join('')}</select><select aria-label="พื้นที่" onchange="setJobFilter('location',this.value)">${locs.map(l=>`<option value="${esc(l)}" ${l===state.location?'selected':''}>${esc(l)}</option>`).join('')}</select></div><div class="result" id="jobs-result">พบ ${filtered.length} ตำแหน่งจาก ${state.posts.length} ประกาศ</div><div class="listing" id="jobs-listing">${renderFilteredJobsBody(filtered)}</div>`;
  };
  const profilePage = () => {
    if (!state.student) return `${shellHeader('โปรไฟล์นักศึกษา','เข้าสู่ระบบเพื่อจัดการข้อมูลโปรไฟล์')}<section class="panel">${box('ต้องมีบัญชีนักศึกษาก่อน')}<button class="btn primary" onclick="openAuth('student')">เข้าสู่ระบบ / สมัครบัญชี</button></section>`;
    const s=state.student;
    return `${shellHeader('โปรไฟล์ของฉัน','ข้อมูลนี้ช่วยให้บริษัทเข้าใจประสบการณ์ของคุณ',`<button class="btn secondary" onclick="logout()">ออกจากระบบ</button>`)}<section class="panel"><form class="formgrid" onsubmit="saveStudentProfile(event)"><div class="field full profile-photo-row"><div class="profile-photo" id="profile-photo-preview">${studentAvatar(s)}</div><div><b>รูปโปรไฟล์</b><div class="filehint">PNG, JPG หรือ WebP ขนาดไม่เกิน 1.5 MB</div><input name="profileImageFile" type="file" accept="image/png,image/jpeg,image/webp" onchange="previewProfileImage(this)"></div></div><label class="field">ชื่อ-นามสกุล<input name="name" required minlength="2" maxlength="120" value="${esc(s.name)}"></label><label class="field">อีเมล<input value="${esc(s.email)}" disabled></label><label class="field">มหาวิทยาลัย<input name="university" maxlength="160" value="${esc(s.university)}"></label><label class="field">คณะ / สาขา<input name="major" maxlength="140" value="${esc(s.major)}"></label><label class="field">ชั้นปี<input name="year" maxlength="40" value="${esc(s.year)}"></label><label class="field">ลิงก์ Portfolio<input name="portfolioUrl" type="url" value="${esc(s.portfolioUrl)}" placeholder="https://..."></label><label class="field full">ทักษะ (คั่นด้วยจุลภาค)<input name="skills" value="${esc((s.skills||[]).join(', '))}"></label><label class="field full">แนะนำตัว<textarea name="bio" maxlength="2000">${esc(s.bio)}</textarea></label><div class="field full"><button class="btn primary" type="submit">บันทึกโปรไฟล์</button></div></form></section>`;
  };
  const applicationsPage = () => {
    if (!state.student) return `${shellHeader('ใบสมัครของฉัน','เข้าสู่ระบบเพื่อดูความคืบหน้า')}<section class="panel"><button class="btn primary" onclick="openAuth('student')">เข้าสู่ระบบนักศึกษา</button></section>`;
    const rows=state.applications.map(a=>`<tr><td>${esc(a.post?.title||'ประกาศถูกปิดหรือลบ')}</td><td>${esc(a.post?.companyName||'—')}</td><td>${new Date(a.createdAt).toLocaleDateString('th-TH')}</td><td>${statusBadge(a.status)}${a.interviewAt?`<div class="filehint">สัมภาษณ์ ${new Date(a.interviewAt).toLocaleString('th-TH')}</div>`:''}</td></tr>`).join('');
    return `${shellHeader('ใบสมัครของฉัน','ตรวจสถานะและกำหนดการสัมภาษณ์')}<section class="panel">${table(['ตำแหน่ง','บริษัท','วันที่สมัคร','สถานะ'],rows||noRows(4))}</section>`;
  };
  const savedPage = () => `${shellHeader('งานที่บันทึก','กลับมาดูตำแหน่งที่สนใจ')}<div class="listing">${state.savedPosts.map(p=>job(p)).join('')||`<div class="panel empty">${state.student?'ยังไม่มีงานที่บันทึกไว้':'เข้าสู่ระบบเพื่อบันทึกงานที่สนใจ'}${state.student?'':`<br><br><button class="btn primary" onclick="openAuth('student')">เข้าสู่ระบบนักศึกษา</button>`}</div>`}</div>`;
  const applyPage = () => {
    const p=state.posts.find(x=>x.id===state.selectedPost);
    if(!p) return `${shellHeader('ไม่พบประกาศ','ตำแหน่งนี้ปิดรับสมัครหรือไม่อยู่ในระบบ')}<button class="btn primary" onclick="navigate('jobs')">กลับไปดูงาน</button>`;
    if(!state.student) return `${shellHeader(`สมัคร ${esc(p.title)}`,'ต้องเข้าสู่ระบบเพื่อส่งใบสมัครและติดตามสถานะ')}<section class="panel">${job(p,false)}<div style="margin-top:14px"><button class="btn primary" onclick="openAuth('student')">เข้าสู่ระบบ / สมัครนักศึกษา</button></div></section>`;
    if(appliedPostIds().has(p.id)) return `${shellHeader(`สมัคร ${esc(p.title)}`,`${esc(p.companyName)} · ${esc(p.location)} · ${esc(p.workMode)}`)}<section class="panel studentform">${box('คุณได้ส่งใบสมัครตำแหน่งนี้แล้ว')}<div class="actions"><button class="btn primary" onclick="navigate('applications')">ดูใบสมัครของฉัน</button><button class="btn secondary" onclick="navigate('jobs')">ดูตำแหน่งอื่น</button></div></section>`;
    return `${shellHeader(`สมัคร ${esc(p.title)}`,`${esc(p.companyName)} · ${esc(p.location)} · ${esc(p.workMode)}`)}<section class="panel studentform"><p class="jobdetail">${esc(p.description)}</p><p class="sub">คุณสมบัติ: ${esc(p.requirements||'ไม่ระบุ')}${p.dueDate?` · ปิดรับ ${esc(p.dueDate)}`:''}</p><form class="formgrid" onsubmit="submitApplication(event)"><label class="field">ชื่อ-นามสกุล<input name="name" required minlength="2" maxlength="120" value="${esc(state.student.name)}"></label><label class="field">อีเมล<input name="email" type="email" required value="${esc(state.student.email)}"></label><label class="field">คณะ / สาขา<input name="major" required minlength="2" maxlength="140" value="${esc(state.student.major)}"></label><label class="field">ชั้นปี<input name="year" maxlength="40" value="${esc(state.student.year)}"></label><label class="field full">Portfolio<input name="portfolioUrl" type="url" value="${esc(state.student.portfolioUrl)}" placeholder="https://..."></label><label class="field full">CV / Resume PDF ไม่เกิน 2.5 MB<input name="resume" type="file" accept="application/pdf,.pdf" required><span class="filehint">CV จะเห็นได้เฉพาะบริษัทเจ้าของประกาศ</span></label><label class="field full">ข้อความถึงบริษัท<textarea name="note" maxlength="2000"></textarea></label><div class="field full"><button class="btn primary" type="submit">ส่งใบสมัคร</button><div id="apply-message" class="errorline" aria-live="polite"></div></div></form></section>`;
  };
  const companyHomePage = () => {
    if(!state.company) return authPageFor('company');
    const posts=state.workspace?.posts||[], apps=posts.flatMap(p=>p.applicants||[]), open=posts.filter(p=>p.status==='open').length;
    return `${shellHeader(`สวัสดี ${esc(state.company.name)}`,`ประกาศ ${posts.length} รายการ · ผู้สมัคร ${apps.length} คน`,`<button class="btn secondary" onclick="logout()">ออกจากระบบ</button><button class="btn primary" onclick="navigate('post')">＋ สร้างประกาศ</button>`)}<div class="stats">${[[open,'เปิดรับสมัคร'],[posts.length,'ประกาศทั้งหมด'],[apps.length,'ผู้สมัครทั้งหมด'],[apps.filter(a=>a.status==='ใหม่').length,'ใบสมัครใหม่']].map(x=>`<div class="stat"><i>✦</i><div><b>${x[0]}</b><small>${x[1]}</small></div></div>`).join('')}</div><section class="panel"><div class="panelhead"><h3>ประกาศของบริษัท</h3><button class="link" onclick="navigate('post')">＋ สร้างประกาศ</button></div>${posts.map(p=>`<div class="companyjob"><div class="companyjobhead"><div><b>${esc(p.title)}</b><div class="sub">${esc(p.category)} · ${esc(p.location)} · ${p.applicants.length} ใบสมัคร</div></div>${statusBadge(p.status)}</div><div class="actions"><button class="btn secondary" onclick="navigate('candidates')">ดูผู้สมัคร (${p.applicants.length})</button>${p.status==='open'?`<button class="btn secondary" onclick="closePost('${esc(p.id)}')">ปิดรับสมัคร</button>`:''}</div></div>`).join('')||box('ยังไม่มีประกาศ สร้างประกาศแรกของบริษัทได้เลย')}</section>`;
  };
  const authPageFor = r => { state.authRole=r; state.authMode='login'; return authPage(); };
  const postPage = () => {
    if(!state.company) return authPageFor('company');
    const minDate = new Date().toISOString().slice(0, 10);
    return `${shellHeader('สร้างประกาศฝึกงาน','ประกาศจะเปิดให้นักศึกษาค้นหาและสมัครได้ทันที')}<section class="panel"><form class="formgrid" onsubmit="createPost(event)"><label class="field full">ชื่อตำแหน่ง<input name="title" required minlength="4" maxlength="140"></label><label class="field">สายงาน<input name="category" required value="เทคโนโลยี"></label><label class="field">สถานที่<input name="location" required></label><label class="field">รูปแบบ<select name="workMode"><option>Hybrid</option><option>On-site</option><option>Remote</option></select></label><label class="field">เบี้ยเลี้ยง<input name="allowance"></label><label class="field">จำนวนที่รับ<input name="openings" type="number" min="1" max="99" value="1"></label><label class="field">วันปิดรับ<input name="dueDate" type="date" min="${minDate}"></label><label class="field full">รายละเอียดงาน<textarea name="description" required minlength="20" maxlength="6000"></textarea></label><label class="field full">คุณสมบัติ<textarea name="requirements" maxlength="3000"></textarea></label><div class="field full"><button class="btn primary" type="submit">เผยแพร่ประกาศ</button><div id="post-message" class="errorline"></div></div></form></section>`;
  };
  const applicantsPage = interviewsOnly => {
    if(!state.company) return authPageFor('company');
    const nowMin = localDatetimeValue(new Date().toISOString());
    const apps=(state.workspace?.posts||[]).flatMap(p=>(p.applicants||[]).map(a=>({...a,postTitle:p.title,postId:p.id}))).filter(a=>!interviewsOnly||a.interviewAt||a.status==='นัดสัมภาษณ์');
    return `${shellHeader(interviewsOnly?'ตารางสัมภาษณ์':'ผู้สมัครของบริษัท',interviewsOnly?'กำหนดนัดและตรวจวันสัมภาษณ์':'ดูข้อมูลผู้สมัครและจัดการสถานะใบสมัคร')}<section class="panel">${apps.map(a=>`<div class="applicant"><div><b>${esc(a.name)} · ${esc(a.postTitle)}</b><p>${esc(a.major)} ${esc(a.year)} · ${esc(a.email)}</p><p>${esc(a.note||'ไม่มีข้อความเพิ่มเติม')} ${a.portfolioUrl?`· <a href="${esc(a.portfolioUrl)}" target="_blank" rel="noopener">Portfolio ↗</a>`:''}</p><p>${a.interviewAt?`นัดสัมภาษณ์ ${new Date(a.interviewAt).toLocaleString('th-TH')}`:'ยังไม่ได้นัดสัมภาษณ์'} · <a href="${apiPath}?action=resume&id=${encodeURIComponent(a.id)}" target="_blank" rel="noopener">เปิด CV PDF ↗</a></p></div><div class="applicantactions"><select aria-label="สถานะใบสมัคร" onchange="setApplicationStatus('${esc(a.id)}',this.value)">${['ใหม่','กำลังพิจารณา','นัดสัมภาษณ์','ผ่านการคัดเลือก','ไม่ผ่านการคัดเลือก'].map(s=>`<option ${a.status===s?'selected':''}>${s}</option>`).join('')}</select><input aria-label="วันและเวลาสัมภาษณ์" type="datetime-local" min="${nowMin}" value="${esc(localDatetimeValue(a.interviewAt))}" id="interview-${esc(a.id)}"><button class="btn secondary" onclick="scheduleInterview('${esc(a.id)}')">นัด</button></div></div>`).join('')||'<div class="empty">ยังไม่มีผู้สมัครในรายการนี้</div>'}</section>`;
  };
  const companyProfile = () => { if(!state.company)return authPageFor('company'); const c=state.company; return `${shellHeader('โปรไฟล์บริษัท','ข้อมูลที่แสดงควบคู่ประกาศงาน')}<section class="panel"><form class="formgrid" onsubmit="saveCompanyProfile(event)"><label class="field full">ชื่อบริษัท<input name="name" required minlength="2" maxlength="120" value="${esc(c.name)}"></label><label class="field full">เว็บไซต์<input name="website" type="url" value="${esc(c.website)}" placeholder="https://..."></label><label class="field full">เกี่ยวกับบริษัท<textarea name="description" maxlength="2000">${esc(c.description)}</textarea></label><div class="field full"><button class="btn primary" type="submit">บันทึกข้อมูลบริษัท</button></div></form></section>`; };
  const adminHome = () => {
    if(!state.admin) return authPageFor('admin');
    const d=state.adminData||{counts:{},posts:[],companies:[],students:[]}, c=d.counts;
    return `${shellHeader('ภาพรวมระบบ','ข้อมูลจริงจากฐานข้อมูล',`<button class="btn secondary" onclick="logout()">ออกจากระบบ</button>`)}<div class="stats">${[[c.students,'นักศึกษา'],[c.companies,'บริษัท'],[c.openPosts,'ประกาศเปิดรับ'],[c.applications,'ใบสมัคร']].map(x=>`<div class="stat"><i>▤</i><div><b>${x[0]??0}</b><small>${x[1]}</small></div></div>`).join('')}</div><section class="panel"><div class="panelhead"><h3>ประกาศล่าสุด</h3><button class="link" onclick="navigate('moderation')">จัดการประกาศ →</button></div>${table(['ตำแหน่ง','บริษัท','สถานะ','ผู้สมัคร'],d.posts.slice(0,8).map(p=>`<tr><td>${esc(p.title)}</td><td>${esc(p.companyName)}</td><td>${statusBadge(p.status)}</td><td>${p.applicationCount}</td></tr>`).join('')||noRows(4))}</section>`;
  };
  const adminList = key => {
    if(!state.admin) return authPageFor('admin');
    const d=state.adminData||{companies:[],students:[],posts:[]};
    if(key==='companies') return `${shellHeader('จัดการบริษัท','ตรวจบัญชีและระงับการใช้งานเมื่อจำเป็น')}<section class="panel">${table(['บริษัท','อีเมล','สร้างเมื่อ','สถานะ','การจัดการ'],d.companies.map(c=>`<tr><td>${esc(c.name)}</td><td>${esc(c.email)}</td><td>${new Date(c.createdAt).toLocaleDateString('th-TH')}</td><td>${statusBadge(c.status||'active')}</td><td><button class="link" onclick="companyStatus('${esc(c.id)}','${c.status==='suspended'?'active':'suspended'}')">${c.status==='suspended'?'เปิดใช้งาน':'ระงับ'}</button></td></tr>`).join('')||noRows(5))}</section>`;
    if(key==='students') return `${shellHeader('จัดการนักศึกษา','บัญชีและข้อมูลโปรไฟล์นักศึกษา')}<section class="panel">${table(['ชื่อ','อีเมล','สาขา','มหาวิทยาลัย','สมัครเมื่อ'],d.students.map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(s.email)}</td><td>${esc(s.major||'—')}</td><td>${esc(s.university||'—')}</td><td>${new Date(s.createdAt).toLocaleDateString('th-TH')}</td></tr>`).join('')||noRows(5))}</section>`;
    if(key==='moderation') return `${shellHeader('ตรวจประกาศ','อนุมัติ เปิด หรือปิดประกาศงาน')}<section class="panel">${table(['ตำแหน่ง','บริษัท','สร้างเมื่อ','สถานะ','การจัดการ'],d.posts.map(p=>`<tr><td>${esc(p.title)}</td><td>${esc(p.companyName)}</td><td>${new Date(p.createdAt).toLocaleDateString('th-TH')}</td><td>${statusBadge(p.status)}</td><td><button class="link" onclick="moderatePost('${esc(p.id)}','open')">เปิด</button> · <button class="link" onclick="moderatePost('${esc(p.id)}','closed')">ปิด</button> · <button class="link" onclick="moderatePost('${esc(p.id)}','rejected')">ไม่อนุมัติ</button></td></tr>`).join('')||noRows(5))}</section>`;
    return `${shellHeader('รายงานระบบ','ส่งออกข้อมูลที่มีอยู่ในระบบ')}<section class="panel"><p>รายงานประกอบด้วยบริษัท นักศึกษา ประกาศงาน และใบสมัคร</p><a class="btn primary" href="${apiPath}?action=admin-reports-csv">ดาวน์โหลด CSV</a></section>`;
  };
  const content = () => {
    if(page==='auth') return authPage();
    if(role==='admin') return page==='companies'||page==='students'||page==='moderation'||page==='reports'?adminList(page):adminHome();
    if(role==='company') return page==='post'?postPage():page==='candidates'?applicantsPage(false):page==='interviews'?applicantsPage(true):page==='company'?companyProfile():companyHomePage();
    if(page==='jobs') return jobsPage(); if(page==='profile') return profilePage(); if(page==='applications') return applicationsPage(); if(page==='saved') return savedPage(); if(page==='apply') return applyPage();
    if(page==='prep') return `${shellHeader('เตรียมตัวสมัคร','เคล็ดลับพื้นฐานก่อนส่งใบสมัคร')}<div class="listing">${[['📄','เตรียม CV','เน้นทักษะและผลงานที่เกี่ยวข้องกับตำแหน่ง'],['🎤','เตรียมสัมภาษณ์','ทบทวนผลงานและตัวอย่างการแก้ปัญหา'],['🔎','ศึกษาบริษัท','อ่านรายละเอียดงานและเว็บไซต์บริษัทก่อนสมัคร']].map(x=>`<section class="panel"><h3>${x[0]} ${x[1]}</h3><p class="sub">${x[2]}</p></section>`).join('')}</div>`;
    return studentHome();
  };
  function render() {
    setNav();
    document.querySelector('#content').innerHTML = content();
    document.querySelector('#crumb').innerHTML = `${roleLabel()}　/　<b>${esc(headings[page]||'หน้าหลัก')}</b>`;
    document.querySelectorAll('.role button').forEach(b => b.classList.toggle('on', b.dataset.r === role));
  }
  async function reloadStudent(required = false) { try { const p=await request('student-profile'); state.student=p.student; const [savedData,apps]=await Promise.all([request('student-saved'),request('student-applications')]); state.savedPosts=savedData.posts||[]; state.applications=apps.applications||[]; } catch (error) { state.student=null; state.savedPosts=[]; state.applications=[]; if(required)throw error; } }
  async function reloadCompany() { try { state.workspace=await request('company'); state.company=state.workspace.company; } catch { state.workspace=null; state.company=null; } }
  async function reloadAdmin() { try { state.adminData=await request('admin-dashboard'); state.admin=true; } catch { state.adminData=null; state.admin=false; } }
  async function reloadPosts() { try { state.posts=(await request('list')).posts||[]; savePostsCache(state.posts); } catch { state.posts=[]; } }
  async function bootstrap() {
    try {
      const data = await request('bootstrap');
      state.posts = data.posts || [];
      savePostsCache(state.posts);
      if (data.role === 'student') {
        role = 'student';
        state.student = data.student || null;
        state.savedPosts = data.savedPosts || [];
        state.applications = data.applications || [];
      } else if (data.role === 'company') {
        role = 'company';
        state.company = data.company || null;
        state.workspace = data.workspace || null;
      } else if (data.role === 'admin') {
        role = 'admin';
        state.admin = true;
        state.adminData = data.adminData || null;
      }
    } catch {} finally {
      state.booting = false;
      render();
    }
  }
  const clearRoleState = () => { state.student=null;state.company=null;state.admin=false;state.workspace=null;state.adminData=null;state.savedPosts=[];state.applications=[]; };
  window.render=render;
  window.navigate = async next => {
    page=next;
    render();
    window.scrollTo({top:0,behavior:'smooth'});
    if(role==='student'&&state.student&&(next==='applications'||next==='saved'||next==='profile')){await reloadStudent();render();}
    else if(role==='company'&&state.company&&(next==='candidates'||next==='interviews'||next==='home')){await reloadCompany();render();}
    else if(role==='admin'&&state.admin){await reloadAdmin();render();}
  };
  window.setRole = async next => {
    role = next;
    page = 'home';
    render();
    if (next === 'student' && state.posts.length === 0) { await reloadPosts(); render(); }
  };
  window.go = window.navigate;
  window.searchFromTop = value => {
    state.query = String(value || '').trim();
    role = 'student';
    page = 'jobs';
    render();
  };
  window.openAuth = r => { state.authRole=r; state.authMode='login'; role=r; page='auth'; render(); };
  window.setAuthMode = mode => { state.authMode=mode; render(); };
  window.setJobFilter = (key,value) => {
    state[key] = value;
    if (key === 'query') {
      const topSearch = document.querySelector('#top-search');
      if (topSearch && topSearch.value !== value) topSearch.value = value;
      const filtered = filteredPosts();
      const resultEl = document.querySelector('#jobs-result');
      const listingEl = document.querySelector('#jobs-listing');
      if (resultEl && listingEl) {
        resultEl.textContent = `พบ ${filtered.length} ตำแหน่งจาก ${state.posts.length} ประกาศ`;
        listingEl.innerHTML = renderFilteredJobsBody(filtered);
        return;
      }
    }
    render();
  };
  window.submitAuth = async event => {
    event.preventDefault();
    const f=event.currentTarget, btn=f.querySelector('button[type="submit"]'), values=Object.fromEntries(new FormData(f)), msg=document.querySelector('#auth-message');
    msg.textContent='กำลังตรวจสอบ…';
    if (btn) btn.disabled = true;
    try {
      if(state.authRole==='company'){
        const action=state.authMode==='register'?'register':'login';
        const out=await request(action,'POST',values);
        clearRoleState();
        state.company=out.company; role='company';
        await reloadCompany();
      } else if(state.authRole==='student'){
        const action=state.authMode==='register'?'student-register':'student-login';
        const out=await request(action,'POST',values);
        clearRoleState();
        state.student=out.student; role='student';
        await reloadStudent(true);
      } else {
        await request('admin-login','POST',values);
        clearRoleState();
        await reloadAdmin();
        role='admin';
      }
      page='home'; await reloadPosts(); render(); flash('เข้าสู่ระบบสำเร็จ');
    } catch(e){ msg.textContent=e.message; }
    finally { if (btn) btn.disabled = false; }
  };
  window.logout = async () => { try{await request('logout','POST',{});}catch{} clearRoleState(); role='student';page='home';await reloadPosts();render();flash('ออกจากระบบแล้ว'); };
  window.toggleSave = async postId => { if(!state.student){openAuth('student');return;} try{const saved=state.student.savedPostIds?.includes(postId);const out=await request('student-saved','POST',{postId,saved:!saved});state.student.savedPostIds=out.savedPostIds;await reloadStudent();render();flash(saved?'นำออกจากงานที่บันทึก':'บันทึกงานแล้ว');}catch(e){flash(e.message);} };
  window.openApplication = postId => {state.selectedPost=postId;page='apply';render();window.scrollTo({top:0,behavior:'smooth'});};
  window.submitApplication = async event => {
    event.preventDefault();
    const f=event.currentTarget, btn=f.querySelector('button[type="submit"]'), fields=new FormData(f), file=fields.get('resume'), msg=document.querySelector('#apply-message');
    msg.className='errorline';
    const isPdf = file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
    if(!isPdf||file.size>2.5*1024*1024){msg.textContent='เลือกไฟล์ PDF ไม่เกิน 2.5 MB';return;}
    msg.textContent='กำลังส่งใบสมัคร…';
    if (btn) btn.disabled = true;
    try{
      const resumeData=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});
      await request('apply','POST',{postId:state.selectedPost,name:fields.get('name'),email:fields.get('email'),major:fields.get('major'),year:fields.get('year'),portfolioUrl:fields.get('portfolioUrl'),note:fields.get('note'),resumeName:file.name,resumeData});
      await reloadStudent();
      render();
      flash('ส่งใบสมัครเรียบร้อย');
    }catch(e){msg.className='errorline';msg.textContent=e.message;}
    finally{ if (btn) btn.disabled = false; }
  };
  window.previewProfileImage=input=>{const file=input.files?.[0];if(!file)return;if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1.5*1024*1024){input.value='';flash('เลือกรูป PNG, JPG หรือ WebP ขนาดไม่เกิน 1.5 MB');return;}const preview=document.querySelector('#profile-photo-preview');if(preview)preview.innerHTML=`<img src="${URL.createObjectURL(file)}" alt="ตัวอย่างรูปโปรไฟล์">`;};
  window.saveStudentProfile=async event=>{
    event.preventDefault();
    const form=event.currentTarget, btn=form.querySelector('button[type="submit"]'), fields=new FormData(form), values=Object.fromEntries(fields), file=fields.get('profileImageFile');
    delete values.profileImageFile;
    if (btn) btn.disabled = true;
    try{
      if(file?.size){
        if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1.5*1024*1024)throw new Error('เลือกรูป PNG, JPG หรือ WebP ขนาดไม่เกิน 1.5 MB');
        values.profileImage=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
      }
      const out=await request('student-profile','POST',values);
      state.student=out.student;
      render();
      flash('บันทึกโปรไฟล์และรูปแล้ว');
    }catch(e){flash(e.message);}
    finally{ if (btn) btn.disabled = false; }
  };
  window.saveCompanyProfile=async event=>{
    event.preventDefault();
    const btn=event.currentTarget.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try{
      const out=await request('company-profile','POST',Object.fromEntries(new FormData(event.currentTarget)));
      state.company=out.company;await reloadCompany();render();flash('บันทึกข้อมูลบริษัทแล้ว');
    }catch(e){flash(e.message);}
    finally{ if (btn) btn.disabled = false; }
  };
  window.createPost=async event=>{
    event.preventDefault();
    const form=event.currentTarget, btn=form.querySelector('button[type="submit"]'), msg=document.querySelector('#post-message');
    msg.textContent='กำลังบันทึก…';
    if (btn) btn.disabled = true;
    try{
      await request('post','POST',Object.fromEntries(new FormData(form)));
      await Promise.all([reloadCompany(), reloadPosts()]);
      page='home';render();flash('สร้างประกาศแล้ว');
    }catch(e){msg.textContent=e.message;}
    finally{ if (btn) btn.disabled = false; }
  };
  window.closePost=async postId=>{if(!confirm('ปิดรับสมัครตำแหน่งนี้หรือไม่?'))return;try{await request('close','POST',{postId});await Promise.all([reloadCompany(), reloadPosts()]);render();flash('ปิดรับสมัครแล้ว');}catch(e){flash(e.message);}};
  window.setApplicationStatus=async(applicationId,status)=>{try{await request('status','POST',{applicationId,status});await reloadCompany();render();flash('อัปเดตสถานะแล้ว');}catch(e){flash(e.message);}};
  window.scheduleInterview=async applicationId=>{const value=document.querySelector(`#interview-${CSS.escape(applicationId)}`)?.value;if(!value){flash('เลือกวันและเวลาสัมภาษณ์ก่อน');return;}try{await request('interview','POST',{applicationId,interviewAt:new Date(value).toISOString()});await reloadCompany();render();flash('บันทึกนัดสัมภาษณ์แล้ว');}catch(e){flash(e.message);}};
  window.moderatePost=async(postId,status)=>{try{await request('admin-moderate-post','POST',{postId,status});await Promise.all([reloadAdmin(), reloadPosts()]);render();flash('ปรับสถานะประกาศแล้ว');}catch(e){flash(e.message);}};
  window.companyStatus=async(companyId,status)=>{try{await request('admin-company-status','POST',{companyId,status});await Promise.all([reloadAdmin(), reloadPosts()]);render();flash('ปรับสถานะบัญชีแล้ว');}catch(e){flash(e.message);}};

  render();
  bootstrap();
})();
