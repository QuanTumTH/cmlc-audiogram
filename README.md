# CMLC Audiogram

เว็บแอปทำวิดีโอ Audiogram ภาษาไทย บนเบราว์เซอร์ ใช้ได้ทั้งคอมพิวเตอร์และมือถือ
อัปโหลดเสียง → ถอดเสียงอัตโนมัติ → เลือกช่วงคลิป (≤ 5 นาที) → ออกแบบเลย์เอาต์ → ส่งออกวิดีโอ

Deploy บน Cloudflare Pages (โปรเจกต์ `bca-visualstudio`)

## ความสามารถหลัก
- **ถอดเสียง**: ใช้ Google Gemini เป็นหลัก ส่วน Cloudflare Workers AI Whisper ใช้สำรองอัตโนมัติ
  - ระบบเลือกโมเดลเองตามลำดับ: transcribe → 3.1-flash-lite → 2.5-flash
  - ไฟล์จากมือถือ (.m4a/.mov) จะถูกแปลงเป็น WAV 16 kHz ในเบราว์เซอร์ก่อนส่ง
  - จัดจังหวะคำบรรยายให้ตรงกับจุดเริ่มพูดจริงในคลื่นเสียง และปรับ Sync เองได้
- **คำบรรยายภาษาไทย**: ตัดคำด้วย Intl.Segmenter แสดงเป็นย่อหน้าประโยคตามบรรทัดที่บันทึก ขนาดตัวอักษรคงที่ มี Preset Audiogram / Karaoke / TikTok / คำต่อคำ
- **เลย์เอาต์แบบ Canva**: เลเยอร์ รูปทรง กรอบรูป ครอปภาพ พื้นหลังแก้ไขได้ สีเดียวหรือไล่สี (ข้อความ / ไฮไลต์ / คลื่นเสียง)
- **เทมเพลต** 39 แบบ ใน 10 หมวด รองรับ 1:1, 4:5, 9:16, 16:9
- **ส่งออก**: ดูตัวอย่างก่อนส่งออก (▶︎) ได้ไฟล์ MP4/WebM บนมือถือแชร์หรือบันทึกลงคลังภาพได้
- **Admin**: กด 🔒 ใส่รหัสผ่านผู้ดูแลเพื่อตั้ง API Key ของระบบ คีย์เก็บถาวรใน Cloudflare KV และผู้ใช้ทั่วไปมองไม่เห็น

## โครงสร้าง
```
index.html               แอปทั้งหมด (single file)
assets/                  ภาพประกอบเทมเพลต
functions/api/
  gemini.js              ถอดเสียงด้วย Gemini (Google ตรง หรือผ่าน OpenRouter)
  transcribe.js          ถอดเสียงด้วย Workers AI Whisper (สำรอง)
  admin.js               หน้า Admin: ตรวจรหัสผ่าน และตั้ง/ลบ API Key (KV)
  podcasts.js            ค้นหาและดึงตอนจาก Apple Podcasts
wrangler.toml            Cloudflare bindings (AI, KV: SETTINGS)
deploy.ps1               deploy ขึ้น Cloudflare Pages
setup-admin.ps1          ตั้งค่าครั้งแรก: สร้าง KV + ตั้งรหัสผ่าน Admin + deploy
push-github.ps1          อัปโหลดโปรเจกต์ขึ้น GitHub
skills/cmlc-audiogram/   Skill สำหรับ Claude: คู่มือพัฒนาและดูแลโปรเจกต์นี้
```

## ติดตั้งและ Deploy
```powershell
npx wrangler login
.\setup-admin.ps1     # ครั้งแรกเท่านั้น
.\deploy.ps1          # ทุกครั้งที่แก้ไข
```
จากนั้นเปิดเว็บ กด 🔒 เข้าสู่ระบบผู้ดูแล แล้ววาง API Key จาก Google AI Studio (ขึ้นต้นด้วย `AQ.` หรือ `AIza`)

## ความปลอดภัย
- ห้าม commit คีย์หรือรหัสผ่านลงโค้ด (`.gitignore` กันไฟล์ secret ไว้แล้ว)
- ค่าลับเก็บใน Cloudflare เท่านั้น: Secret `ADMIN_PASSWORD`, `GEMINI_API_KEY` (ถ้าใช้) และ KV `SETTINGS`
