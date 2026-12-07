# ฝึกดี — เว็บหาที่ฝึกงานสำหรับนักศึกษา

โปรเจกต์ Node.js standalone สำหรับนักศึกษาและบริษัท มีทั้งระบบประกาศงาน สมัครงาน แนบ CV และจัดการใบสมัคร

## เริ่มใช้งานในเครื่อง

1. ติดตั้ง Node.js 18 ขึ้นไป
2. เปิด Terminal ในโฟลเดอร์โปรเจกต์ แล้วรัน `npm start`
3. เปิด `http://localhost:3000/internship-design.html`

ตอนพัฒนาในเครื่อง ระบบจะบันทึกข้อมูลไว้ที่ `.internship-data/` โดยอัตโนมัติ

## เตรียมใช้งานบน Vercel

Vercel Functions ไม่เก็บไฟล์ที่เขียนลงดิสก์ จึงต้องตั้งค่า Supabase เพื่อเก็บข้อมูลและ CV อย่างถาวร

1. สร้างโปรเจกต์ที่ [Supabase](https://supabase.com/)
2. เปิด **SQL Editor** แล้วรันไฟล์ [`api/schema-internships.sql`](api/schema-internships.sql) หนึ่งครั้ง
3. ไปที่ **Project Settings → API** แล้วคัดลอก Project URL และ `service_role` key
4. เปิดโปรเจกต์ใน Vercel ไปที่ **Settings → Environment Variables** แล้วเพิ่ม:

   - `SUPABASE_URL` = Project URL ของ Supabase
   - `SUPABASE_SERVICE_ROLE_KEY` = `service_role` key
   - `INTERNSHIP_STORAGE_BUCKET` = `internship-cvs` (ใส่หรือไม่ใส่ก็ได้)

5. เลือก Production (และ Preview ถ้าต้องการ) แล้วกด Save
6. ไปที่ **Deployments** แล้วกด **Redeploy** deployment ล่าสุด

เก็บ `service_role` key ไว้ใน Environment Variables ของ Vercel เท่านั้น ห้ามใส่ในไฟล์หน้าเว็บหรือ commit ลง GitHub และไม่ต้องส่ง key ให้ใคร

## อัปเดต GitHub จาก Windows PowerShell

หลังแตก ZIP ให้คัดลอกไฟล์โปรเจกต์ทับไฟล์เดิมใน `C:\Users\S14\Downloads\internship-platform` แล้วรัน:

```powershell
cd "C:\Users\S14\Downloads\internship-platform"
git add .
git commit -m "Use Supabase storage on Vercel"
git push
```

หาก Git แจ้งว่าไม่มีการเปลี่ยนแปลง ให้ตรวจว่าได้คัดลอกไฟล์ทับโปรเจกต์ถูกโฟลเดอร์แล้ว

## ระบบที่มี

- บริษัทสมัครบัญชีและเข้าสู่ระบบด้วยอีเมล/รหัสผ่านแบบ scrypt
- บริษัทสร้างประกาศฝึกงาน ดูผู้สมัคร และปิดรับสมัคร
- นักศึกษาค้นหาและสมัคร พร้อมแนบ CV/Resume PDF ไม่เกิน 2.5 MB
- CV อยู่ใน private Supabase Storage; บริษัทเห็นและเปิดไฟล์ของผู้สมัครในประกาศของตนได้
- บน Vercel ข้อมูลระบบเก็บใน Supabase Postgres
