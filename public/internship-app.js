'use strict';

const internshipApi = '/api/internships';
const basePageContent = pageContent;
let livePosts = [], companyAccount = null, companyWorkspace = null, companyAuthTab = 'register', selectedInternship = null;
const api = async (action, options = {}) => {
  const response = await fetch(`${internshipApi}?action=${encodeURIComponent(action)}${options.id ? `&id=${encodeURIComponent(options.id)}` : ''}`, {
    method: options.method || 'GET', credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : {},
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(data?.message || 'คำขอไม่สำเร็จ');
  return data;
};
const attr = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const liveAsCard = p => ({ icon: '✳', company: p.companyName, title: p.title, category: p.category, place: `${p.location} · ${p.workMode}`, skills: [p.allowance || 'มีเบี้ยเลี้ยง', `${p.openings} อัตรา`], match: 'เปิดรับสมัคร', postId: p.id, dueDate: p.dueDate });
function allInternshipCards() { return [...livePosts.map(liveAsCard), ...listings.map((p, i) => ({ ...p, skills: [p[5], p[6]], title: p[2], category: p[3], company: p[1], icon: p[0], place: p[4], match: p[7], demo: true, demoIndex: i }))]; }

jobCard = function(job, index) {
  return `<article class="job"><div class="companylogo">${attr(job.icon)}</div><div><h4>${attr(job.title)}</h4><div class="sub">${attr(job.company)}　·　${attr(job.place)}</div><div class="jobmeta"><span class="tag">${attr(job.category)}</span>${(job.skills || []).map(s => `<span class="tag">${attr(s)}</span>`).join('')}</div></div><div class="tail"><span class="match">${attr(job.match?.includes('%') ? `เข้ากับคุณ ${job.match}` : job.match || 'เปิดรับสมัคร')}</span><button class="bookmark ${saved.has(index) ? 'saved' : ''}" aria-label="บันทึกงาน" onclick="toggleSave(${index})">${saved.has(index) ? '♥' : '♡'}</button>${job.postId ? `<button class="link" onclick="openApplication('${attr(job.postId)}')">สมัครงาน</button>` : ''}</div></article>`;
};

function companyAuthPage() {
  const registering = companyAuthTab === 'register';
  return `${header('พื้นที่สำหรับบริษัท','สร้างประกาศ ค้นหานักศึกษาฝึกงาน และติดตามใบสมัคร')}
    <div class="panel authbox"><div class="authswitch"><button class="${registering ? 'active' : ''}" onclick="companyAuthTab='register';render()">สมัครบัญชีบริษัท</button><button class="${!registering ? 'active' : ''}" onclick="companyAuthTab='login';render()">เข้าสู่ระบบ</button></div>
    <form onsubmit="submitCompanyAuth(event)" class="formgrid">${registering ? `<label class="field full">ชื่อบริษัท<input name="companyName" required minlength="2" maxlength="120" placeholder="เช่น บริษัทของคุณ จำกัด"></label>` : ''}<label class="field full">อีเมลบริษัท<input name="email" type="email" required autocomplete="email" placeholder="you@company.co.th"></label><label class="field full">รหัสผ่าน<input name="password" type="password" required minlength="10" autocomplete="${registering ? 'new-password' : 'current-password'}" placeholder="${registering ? 'อย่างน้อย 10 ตัวอักษร' : 'รหัสผ่านของบริษัท'}"></label><div class="field full"><button class="btn primary" type="submit">${registering ? 'สร้างบัญชีและเริ่มลงประกาศ' : 'เข้าสู่ระบบบริษัท'}</button><div id="company-auth-message" class="errorline" aria-live="polite"></div></div></form>
    <div class="emptycallout">บัญชีบริษัทนี้ใช้สำหรับจัดการประกาศและดูใบสมัครของบริษัทคุณเท่านั้น CV ของผู้สมัครจะแสดงให้เจ้าของประกาศดูหลังเข้าสู่ระบบ</div></div>`;
}

function companyHome() {
  if (!companyAccount) return companyAuthPage();
  const posts = companyWorkspace?.posts || [];
  const apps = posts.flatMap(p => p.applicants || []);
  const active = posts.filter(p => p.status === 'open').length;
  const newApps = apps.filter(a => a.status === 'ใหม่').length;
  const overview = `<div class="pagehead"><div><div class="eyebrow">พื้นที่บริษัท</div><h1>สวัสดี ${attr(companyAccount.name)} 👋</h1><div class="desc">ลงประกาศงาน ดูผู้สมัคร และเปิด CV ใน workspace ของบริษัท</div></div><div class="actions"><button class="btn secondary" onclick="logoutCompany()">ออกจากระบบ</button><button class="btn primary" onclick="navigate('post')">＋ สร้างประกาศ</button></div></div>`;
  if (page === 'post') return `${header('สร้างประกาศฝึกงาน','กรอกรายละเอียดให้ชัด นักศึกษาจะได้รู้ว่างานนี้เหมาะกับใคร')}<section class="panel"><form class="formgrid" onsubmit="createInternshipPost(event)"><label class="field full">ชื่อตำแหน่ง<input name="title" required minlength="4" maxlength="140" placeholder="เช่น UX/UI Design Intern"></label><label class="field">สายงาน<select name="category"><option>เทคโนโลยี</option><option>ออกแบบ</option><option>การตลาด</option><option>ธุรกิจ</option><option>บุคคล</option><option>วิศวกรรม</option><option>อื่น ๆ</option></select></label><label class="field">สถานที่<input name="location" required placeholder="เช่น กรุงเทพฯ"></label><label class="field">รูปแบบการทำงาน<select name="workMode"><option>Hybrid</option><option>On-site</option><option>Remote</option></select></label><label class="field">เบี้ยเลี้ยง / ค่าตอบแทน<input name="allowance" placeholder="เช่น ฿8,000 / เดือน หรือไม่ระบุ"></label><label class="field">จำนวนที่รับ<input name="openings" type="number" min="1" max="99" value="1"></label><label class="field">ปิดรับสมัครวันที่<input name="dueDate" type="date" min="${new Date().toISOString().slice(0, 10)}"></label><label class="field full">รายละเอียดงาน<textarea name="description" required minlength="20" maxlength="6000" placeholder="หน้าที่ที่จะได้ทำ ทีมที่ร่วมงาน และสิ่งที่นักศึกษาจะได้เรียนรู้"></textarea></label><label class="field full">คุณสมบัติ / ทักษะที่ต้องการ<textarea name="requirements" maxlength="3000" placeholder="คณะ ชั้นปี ทักษะ หรือคุณสมบัติอื่น ๆ"></textarea></label><div class="field full"><button class="btn primary" type="submit">เผยแพร่ประกาศ</button><div id="post-message" aria-live="polite"></div></div></form></section>`;
  if (page === 'candidates') return `${header('ผู้สมัครของบริษัท','เปิดดูข้อมูล ผลงาน ลิงก์ Portfolio และ CV PDF ที่นักศึกษาส่งมา')}<section class="panel">${posts.flatMap(post => (post.applicants || []).map(app => `<div class="applicant"><div><b>${attr(app.name)} · ${attr(post.title)}</b><p>${attr(app.major)} · ${attr(app.year || 'ไม่ระบุชั้นปี')} · ${attr(app.email)}</p>${app.note ? `<p>ข้อความสมัคร: ${attr(app.note)}</p>` : ''}<p>${app.portfolioUrl ? `<a href="${attr(app.portfolioUrl)}" target="_blank" rel="noopener">เปิด Portfolio ↗</a>` : 'ยังไม่ได้แนบลิงก์ Portfolio'}　·　<a href="${internshipApi}?action=resume&id=${encodeURIComponent(app.id)}" target="_blank" rel="noopener">เปิด CV: ${attr(app.resumeName)} ↗</a></p><span class="filehint">สมัครเมื่อ ${new Date(app.appliedAt).toLocaleString('th-TH')}</span></div><div class="applicantactions"><select aria-label="สถานะผู้สมัคร" onchange="updateApplicationStatus('${attr(app.id)}',this.value)">${['ใหม่','กำลังพิจารณา','นัดสัมภาษณ์','ผ่านการคัดเลือก','ไม่ผ่านการคัดเลือก'].map(s => `<option ${app.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>`)).join('') || '<div class="empty">ยังไม่มีใบสมัคร นักศึกษาที่สมัครตำแหน่งของคุณจะแสดงที่นี่</div>'}</section>`;
  return `${overview}${stats([[active,'ประกาศที่เปิดรับ'],[posts.length,'ประกาศทั้งหมด'],[apps.length,'ผู้สมัครทั้งหมด'],[newApps,'ใบสมัครใหม่']])}<div class="cols"><section class="panel"><div class="panelhead"><div><h3>ประกาศของบริษัท</h3><p>จัดการสถานะและตรวจใบสมัครแยกตามตำแหน่ง</p></div><button class="link" onclick="navigate('post')">＋ ลงประกาศ</button></div>${posts.map(post => `<div class="companyjob"><div class="companyjobhead"><div><b>${attr(post.title)}</b><div class="sub">${attr(post.category)} · ${attr(post.location)} · ${attr(post.workMode)} · ${post.applicants.length} ใบสมัคร</div><div class="jobdetail">${attr(post.description)}</div></div><span class="status ${post.status === 'open' ? 'green' : 'gray'}">${post.status === 'open' ? 'กำลังเปิด' : 'ปิดรับแล้ว'}</span></div><div class="actions"><button class="btn secondary" onclick="showApplicants('${attr(post.id)}')">ดูผู้สมัคร (${post.applicants.length})</button>${post.status === 'open' ? `<button class="btn secondary" onclick="closeInternshipPost('${attr(post.id)}')">ปิดรับสมัคร</button>` : ''}</div></div>`).join('') || '<div class="emptycallout">ยังไม่มีประกาศ กด “สร้างประกาศ” เพื่อเริ่มรับสมัครนักศึกษาฝึกงาน</div>'}</section><section class="panel"><div class="panelhead"><h3>ขั้นตอนถัดไป</h3></div><div class="timeline"><div class="step done"><b>สร้างบัญชีบริษัท</b><small>${attr(companyAccount.email)}</small></div><div class="step ${posts.length ? 'done' : 'now'}"><b>ลงประกาศตำแหน่งฝึกงาน</b><small>ใส่รายละเอียดงานและวันปิดรับ</small></div><div class="step ${apps.length ? 'now' : ''}"><b>เปิด CV และตรวจใบสมัคร</b><small>CV เปิดให้บัญชีบริษัทของคุณเท่านั้น</small></div></div></section></div>`;
}

function applicationPage() {
  const post = livePosts.find(p => p.id === selectedInternship);
  if (!post) return `${header('เลือกประกาศงานจริงเพื่อสมัคร','เฉพาะประกาศจากบริษัทที่ลงทะเบียนเท่านั้นที่รับใบสมัครได้')}<button class="btn primary" onclick="navigate('jobs')">ดูตำแหน่งงาน</button>`;
  return `${header('สมัคร '+attr(post.title),'ส่งข้อมูลติดต่อ ลิงก์ผลงาน และ CV PDF ให้บริษัทพิจารณา')}<section class="panel studentform"><div class="companyjob"><b>${attr(post.companyName)} · ${attr(post.location)} · ${attr(post.allowance || 'ค่าตอบแทนตามตกลง')}</b><p class="jobdetail">${attr(post.description)}</p><p class="sub">คุณสมบัติ: ${attr(post.requirements || 'ดูรายละเอียดเพิ่มเติมกับบริษัท')}</p></div><form class="formgrid" onsubmit="submitInternshipApplication(event)"><label class="field">ชื่อ-นามสกุล<input name="name" required minlength="2" maxlength="120"></label><label class="field">อีเมล<input name="email" type="email" required></label><label class="field">คณะ / สาขา<input name="major" required minlength="2" placeholder="เช่น นิเทศศาสตร์"></label><label class="field">ชั้นปี<input name="year" placeholder="เช่น ปี 3"></label><label class="field full">ลิงก์ผลงานหรือ Portfolio (ถ้ามี)<input name="portfolioUrl" type="url" placeholder="https://..."></label><label class="field full">CV / Resume (PDF ไม่เกิน 2.5 MB)<input name="resume" type="file" accept="application/pdf,.pdf" required><span class="filehint">บริษัทที่ลงประกาศนี้จะเปิดดู CV ได้หลังเข้าสู่ระบบ ข้อมูลจะไม่แสดงในรายการสาธารณะ</span></label><label class="field full">ข้อความถึงบริษัท<textarea name="note" maxlength="2000" placeholder="บอกสั้น ๆ ว่าทำไมสนใจตำแหน่งนี้"></textarea></label><div class="field full"><button class="btn primary" type="submit">ส่งใบสมัคร</button><div id="apply-message" aria-live="polite"></div></div></form></section>`;
}

pageContent = function() {
  if (role === 'company') return companyHome();
  if (page === 'apply') return applicationPage();
  if (page === 'home' && role === 'student') {
    const cards = allInternshipCards();
    if (livePosts.length) {
      const old = studentHome();
      const recommend = cards.slice(0, 3).map((j, i) => jobCard(j, i)).join('');
      return old.replace(/<div class="joblist">[\s\S]*?<\/div><\/section>/, `<div class="joblist">${recommend}</div></section>`);
    }
    return studentHome();
  }
  if (page === 'jobs') {
    const cards = allInternshipCards();
    const filtered = cards.filter(job => (category === 'ทั้งหมด' || job.category === category) && (!query || `${job.title} ${job.company} ${job.category} ${job.place}`.toLowerCase().includes(query.toLowerCase())));
    const cats = ['ทั้งหมด','ออกแบบ','การตลาด','เทคโนโลยี','บุคคล','ธุรกิจ'];
    return `${header('งานฝึกงานที่ใช่ รอคุณอยู่ 🌱','ตำแหน่งที่บริษัทเปิดรับสมัครจริง พร้อมข้อมูลที่ช่วยให้ตัดสินใจ')}<div class="filters"><input placeholder="⌕　ชื่อตำแหน่ง บริษัท หรือทักษะ" value="${attr(query)}" oninput="query=this.value;render()"><select onchange="category=this.value;render()">${cats.map(c=>`<option ${category===c?'selected':''}>${c}</option>`).join('')}</select><select><option>ทุกพื้นที่</option><option>กรุงเทพฯ</option><option>ทำงานทางไกล</option></select></div><div class="chips">${cats.map(c=>`<button class="chip ${category===c?'sel':''}" onclick="category='${c}';render()">${c}</button>`).join('')}</div><div class="result">พบ ${filtered.length} ตำแหน่ง · บริษัทที่ลงทะเบียนแล้ว ${livePosts.length} ตำแหน่ง</div><div class="listing">${filtered.map((j,i)=>jobCard(j,i)).join('') || '<div class="empty">ยังไม่พบตำแหน่ง ลองเปลี่ยนตัวกรองดูนะ</div>'}</div>`;
  }
  return basePageContent();
};

function render() {
  renderNav();
  document.querySelector('#content').innerHTML = pageContent();
  document.querySelector('#crumb').innerHTML = (role === 'student' ? 'พื้นที่นักศึกษา' : role === 'company' ? 'พื้นที่บริษัท' : 'ผู้ดูแลระบบ') + '　/　<b>' + (titles[page] || 'หน้าหลัก') + '</b>';
}
function navigate(next) { page = next; render(); scrollTo({ top: 0, behavior: 'smooth' }); }
function setRole(next) { role = next; page = 'home'; document.querySelectorAll('.role button').forEach(button => button.classList.toggle('on', button.dataset.r === next)); render(); if (next === 'company') refreshCompany(); }
async function refreshPublicPosts() { try { const data = await api('list'); livePosts = data.posts || []; } catch (e) { livePosts = []; } }
async function refreshCompany() { try { const data = await api('company'); companyAccount = data.company; companyWorkspace = data; } catch { companyAccount = null; companyWorkspace = null; } if (role === 'company') render(); }
async function submitCompanyAuth(event) { event.preventDefault(); const form = event.currentTarget, values = Object.fromEntries(new FormData(form)); const message = document.querySelector('#company-auth-message'); message.className = 'errorline'; message.textContent = 'กำลังตรวจสอบบัญชี…'; try { const result = await api(companyAuthTab, { method: 'POST', body: values }); companyAccount = result.company; await refreshCompany(); toast(companyAuthTab === 'register' ? 'สร้างบัญชีบริษัทแล้ว' : 'เข้าสู่ระบบสำเร็จ'); } catch (error) { message.textContent = error.message; } }
async function logoutCompany() { try { await api('logout', { method: 'POST', body: {} }); } catch {} companyAccount = null; companyWorkspace = null; render(); }
async function createInternshipPost(event) { event.preventDefault(); const form = event.currentTarget, data = Object.fromEntries(new FormData(form)); const message = document.querySelector('#post-message'); message.className = 'errorline'; message.textContent = 'กำลังเผยแพร่…'; try { await api('post', { method: 'POST', body: data }); await refreshCompany(); await refreshPublicPosts(); page = 'home'; render(); toast('เผยแพร่ประกาศแล้ว นักศึกษาสมัครได้ทันที'); } catch (error) { message.textContent = error.message; } }
async function closeInternshipPost(postId) { if (!confirm('ปิดรับสมัครตำแหน่งนี้หรือไม่? นักศึกษาจะส่งใบสมัครใหม่ไม่ได้')) return; try { await api('close', { method: 'POST', body: { postId } }); await refreshCompany(); await refreshPublicPosts(); toast('ปิดรับสมัครแล้ว'); } catch (error) { toast(error.message); } }
function showApplicants(postId) { page = 'candidates'; render(); }
async function updateApplicationStatus(applicationId, status) { try { await api('status', { method: 'POST', body: { applicationId, status } }); await refreshCompany(); toast('อัปเดตสถานะผู้สมัครแล้ว'); } catch (error) { toast(error.message); } }
function openApplication(postId) { selectedInternship = postId; page = 'apply'; render(); scrollTo({ top: 0, behavior: 'smooth' }); }
async function submitInternshipApplication(event) {
  event.preventDefault(); const form = event.currentTarget, fields = new FormData(form), file = fields.get('resume'), message = document.querySelector('#apply-message');
  message.className = 'errorline'; message.textContent = '';
  if (!file || file.type !== 'application/pdf' || file.size > 2.5 * 1024 * 1024) { message.textContent = 'เลือก CV ไฟล์ PDF ขนาดไม่เกิน 2.5 MB'; return; }
  message.textContent = 'กำลังส่งใบสมัคร…';
  try {
    const resumeData = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    await api('apply', { method: 'POST', body: { postId: selectedInternship, name: fields.get('name'), email: fields.get('email'), major: fields.get('major'), year: fields.get('year'), portfolioUrl: fields.get('portfolioUrl'), note: fields.get('note'), resumeName: file.name, resumeData } });
    message.className = 'successline'; message.textContent = 'ส่งใบสมัครสำเร็จ บริษัทจะติดต่อกลับทางอีเมลที่ให้ไว้'; form.reset();
  } catch (error) { message.textContent = error.message; }
}

window.setRole = setRole;
window.navigate = navigate;
window.render = render;
window.toggleSave = function(index) { const job = allInternshipCards()[index]; if (job?.postId) { toast('ประกาศจริงดูได้จากรายการสมัครและบริษัท'); return; } const demoIndex = job?.demoIndex ?? index; if (saved.has(demoIndex)) saved.delete(demoIndex); else saved.add(demoIndex); render(); toast(saved.has(demoIndex) ? 'บันทึกงานไว้แล้ว ♡' : 'นำงานออกจากรายการบันทึก'); };
window.submitCompanyAuth = submitCompanyAuth; window.logoutCompany = logoutCompany; window.createInternshipPost = createInternshipPost; window.closeInternshipPost = closeInternshipPost; window.showApplicants = showApplicants; window.updateApplicationStatus = updateApplicationStatus; window.openApplication = openApplication; window.submitInternshipApplication = submitInternshipApplication;
(async function initInternshipApp() { await refreshPublicPosts(); try { const me = await api('me'); companyAccount = me.company; await refreshCompany(); } catch {} render(); })();
