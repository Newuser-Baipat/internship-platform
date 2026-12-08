# internship — แพลตฟอร์มหาที่ฝึกงาน

เว็บสำหรับนักศึกษาค้นหาและสมัครงานฝึกงาน บริษัทลงประกาศและจัดการผู้สมัคร และผู้ดูแลตรวจสอบข้อมูล

## เริ่มใช้งานในเครื่อง

1. ติดตั้ง Node.js 18 ขึ้นไป
2. เปิด Terminal ที่โฟลเดอร์โปรเจกต์ แล้วรัน `npm start`
3. เปิด `http://localhost:3000/`

ข้อมูลในเครื่องเก็บใน `.internship-data/` และ CV/รูปโปรไฟล์เก็บในโฟลเดอร์ส่วนตัว `uploads/` นอกโฟลเดอร์หน้าเว็บ

## ตั้งค่า Supabase และ Vercel

Vercel Functions ไม่เก็บไฟล์ถาวร ต้องตั้งค่า Supabase ก่อนใช้งานออนไลน์

1. เปิด Supabase **SQL Editor** แล้วรัน [`api/schema-internships.sql`](api/schema-internships.sql)
2. เปิด **Project Settings → API Keys** แล้วคัดลอก **Project URL** และ **Secret API key** (`sb_secret_...`). Publishable key ใช้ในเบราว์เซอร์และใช้แทน Secret key ไม่ได้
3. ใน Vercel ไปที่ **Settings → Environment Variables** แล้วเพิ่มตัวแปรต่อไปนี้ โดยเลือก Production (และ Preview หากใช้):

   - `SUPABASE_URL` = Project URL เช่น `https://<project-ref>.supabase.co` (ไม่ต้องต่อ `/rest/v1`)
   - `SUPABASE_SERVICE_ROLE_KEY` = Secret API key จาก Supabase; ห้ามใช้ Publishable key
   - `INTERNSHIP_STORAGE_BUCKET` = `internship-cvs` (ไม่บังคับ เพราะ SQL สร้าง bucket ชื่อนี้ไว้แล้ว)
   - `INTERNSHIP_ADMIN_EMAIL` = อีเมลผู้ดูแลระบบที่คุณเลือก
   - `INTERNSHIP_ADMIN_PASSWORD` = รหัสผ่านผู้ดูแลระบบที่คาดเดายากและไม่ใช้ซ้ำ

4. หากเคยรัน SQL ก่อนเพิ่มการอัปโหลดรูป ให้รัน [`api/schema-internships.sql`](api/schema-internships.sql) อีกครั้งเพื่ออนุญาตชนิดไฟล์รูปใน private bucket (สคริปต์ใช้ upsert)
5. บันทึกตัวแปรแล้วไป **Deployments → Redeploy** deployment ล่าสุด เพื่อให้ Function โหลดค่าล่าสุด

Secret API key มีสิทธิ์ระดับเซิร์ฟเวอร์: เก็บใน Vercel เท่านั้น อย่าใส่ในโค้ดหน้าเว็บ, GitHub, หรือส่งในแชต ผู้ดูแลระบบจะเข้าได้เมื่อกำหนดตัวแปร `INTERNSHIP_ADMIN_EMAIL` และ `INTERNSHIP_ADMIN_PASSWORD` แล้วเท่านั้น

## ฟังก์ชัน

- นักศึกษา: สมัคร/เข้าสู่ระบบ, อัปโหลดรูปโปรไฟล์, แก้ไขโปรไฟล์, ค้นหาและบันทึกประกาศ, สมัครพร้อมแนบ CV PDF, ติดตามสถานะและเวลาสัมภาษณ์
- บริษัท: สมัคร/เข้าสู่ระบบ, จัดการโปรไฟล์, ลงและปิดประกาศ, ดูผู้สมัคร, เปิด CV เฉพาะประกาศของตน, อัปเดตสถานะและนัดสัมภาษณ์
- ผู้ดูแล: เข้าสู่ระบบแยก, ดูภาพรวม, จัดการสถานะบริษัท, ตรวจ/ปิดประกาศ และส่งออกรายงาน CSV
- รูปโปรไฟล์รองรับ PNG/JPG/WebP ไม่เกิน 1.5 MB; CV รองรับ PDF ไม่เกิน 2.5 MB และเก็บใน private Supabase Storage
- API ตรวจสิทธิ์ผู้ใช้ก่อนส่งรูปส่วนตัวหรือ CV กลับให้เบราว์เซอร์
- รหัสผ่านเก็บด้วย scrypt; session ใช้ cookie แบบ HttpOnly และหมดอายุภายใน 14 วัน

ถ้าหน้าเว็บขึ้นว่ายังไม่ได้ตั้งค่า Supabase ให้ตรวจชื่อ Environment Variables และเลือก Environment ให้ตรงกับ deployment จากนั้น Redeploy อีกครั้ง
