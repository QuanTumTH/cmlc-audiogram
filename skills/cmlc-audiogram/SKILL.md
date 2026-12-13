---
name: cmlc-audiogram
description: ใช้เมื่ออภิชาติต้องการพัฒนา แก้ไข ทดสอบ หรือ deploy เว็บแอป CMLC Audiogram (ทำวิดีโอ Audiogram ภาษาไทยบน Cloudflare Pages: ถอดเสียง Gemini/Whisper, คำบรรยายไทย, เลเยอร์แบบ Canva, ส่งออกวิดีโอ, หน้า Admin ตั้ง API Key) หรือเอ่ยถึง audiogram, bca-visualstudio, คำบรรยายตามเสียง, ถอดเสียงไทย
---

# CMLC Audiogram: คู่มือพัฒนา

## ภาพรวม
- แอปทั้งหมดอยู่ใน `index.html` ไฟล์เดียว (canvas 2D) ส่วนฟังก์ชันฝั่งเซิร์ฟเวอร์อยู่ใน `functions/api/*.js` (Cloudflare Pages Functions)
- โปรเจกต์ Cloudflare Pages: `bca-visualstudio`; bindings: `AI` (Workers AI) และ KV `SETTINGS`
- ขั้นตอนในแอป: 1 อัปโหลด/ถอดเสียง → 2 เลือกช่วงคลิป (≤ 300 วินาที, `MAXCLIP`) → 3 ออกแบบ → 4 ส่งออก

## จุดสำคัญในโค้ด (index.html)
- ถอดเสียง: `transcribe()` ส่งไป `transcribeGemini()` ที่ `/api/gemini` ก่อน ถ้าไม่สำเร็จใช้ `transcribeWhisper()` ที่ `/api/transcribe`
- ไฟล์มือถือ: `needConvert()` ร่วมกับ `toWav16k()` แปลงเป็น WAV 16 kHz mono ส่วน `computeEnv()` และ `alignSegsToAudio()` จัดเวลาวลีให้ตรงจุดเริ่มพูดจริง
- คำไทย: `tokenizeKeep()` (Intl.Segmenter เก็บ flag `sb` = มีช่องว่างก่อนคำ) ส่วน `spW()` คือน้ำหนักเวลาต่อคำ (ไม่นับสระบน/ล่าง/วรรณยุกต์)
- วาดคำบรรยาย: `drawText()` ทำงานโหมด flow (1 ช่วง/บรรทัดที่เคาะ = 1 บรรทัด) แบ่งหน้าตาม `st.capLines` ขนาดตัวอักษรคงที่ บรรทัดยาวเกินกรอบตัดแบบสมดุล และ `st.capSync` ชดเชยเวลา (ค่าเริ่ม +0.2 วินาที)
- สี: `paintOf(role)` รองรับสีเดียวและไล่สี (`st.txtGrad`, `st.hiGrad`, `st.waveGrad`)
- UI แบ่ง 4 แท็บ (`#mTabs`): layers / text / wave / bg ใช้ `data-grp` บนแต่ละ `.p2`
- Admin: ปุ่ม 🔒 เปิด `#admModal` รหัสผ่านเก็บแค่ในหน่วยความจำ (`admPass`)

## ฝั่งเซิร์ฟเวอร์
- `gemini.js`: `getKey()` อ่าน KV `gemini_key` ก่อน ถ้าไม่มีใช้ Secret `GEMINI_API_KEY`
  - คีย์ `sk-or-` ส่งผ่าน OpenRouter ส่วนคีย์อื่น (`AQ.`/`AIza`) ส่งไป Google ตรง
  - ไฟล์ ≤ 14 MB ส่งแนบตรง (inline) ใหญ่กว่านั้นใช้ Files API
  - เจอ 429 ให้ลองโมเดลถัดไปหรือรอ retryDelay แล้วแจ้งเหตุผลด้วย `explain429()` (spending cap / limit 0 / รายวัน / รายนาที)
- `admin.js`: header `X-Admin-Password` เทียบกับ Secret `ADMIN_PASSWORD` ผิด 5 ครั้งล็อก 15 นาที actions คือ `setKey` (ตรวจคีย์ก่อนบันทึก) และ `clearKey`

## กฎการทำงาน
- ไฟล์ `.ps1` ต้องเป็น ASCII ล้วน ผู้ใช้รัน deploy เอง (`.\deploy.ps1`)
- ห้ามใส่คีย์หรือรหัสผ่านในโค้ดหรือแชต ค่าลับตั้งผ่าน Cloudflare หรือหน้า Admin เท่านั้น
- ก่อนแก้ ให้สำรองไฟล์ จากนั้นแก้ด้วยการแทนที่ข้อความที่ตรงกันแบบระบุชัด (assert count == 1)
- ทดสอบด้วย headless Chrome (`@sparticuz/chromium@131` + `puppeteer-core@23`) และฟอนต์ไทย `fonts-thai-tlwg` ทั้งขนาดเดสก์ท็อป 1300px และมือถือ 390px ให้ mock `/api/*` ด้วย request interception และต้องไม่มี pageerror
- ตอบผู้ใช้เป็นภาษาไทย สั้น พร้อมภาพผลทดสอบ และคำสั่ง deploy
