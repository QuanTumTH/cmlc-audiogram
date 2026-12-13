// Cloudflare Pages Function: ถอดเสียงด้วย Google Gemini (คีย์เก็บฝั่งเซิร์ฟเวอร์)
// ผู้ดูแลตั้งค่า Secret ชื่อ GEMINI_API_KEY ใน Cloudflare Dashboard > bca-visualstudio > Settings > Variables and Secrets
// GET  /api/gemini  -> สถานะ (ไม่เปิดเผยคีย์)
// POST /api/gemini  -> body = ไฟล์เสียง, header: X-Transcription-Language, X-Transcription-Hint (URI-encoded), X-Audio-Duration
const API = "https://generativelanguage.googleapis.com";
const PREF = [/^gemini-[\d.]+-transcribe$/, /^gemini-3\.1-flash-lite$/, /^gemini-2\.5-flash$/, /^gemini-flash-lite-latest$/, /^gemini-flash-latest$/, /^gemini-2\.5-flash-lite$/];
const J = { "Content-Type": "application/json", "Cache-Control": "no-store" };
// คีย์ที่ผู้ดูแลตั้งผ่านหน้า Admin (KV: SETTINGS) มาก่อน · ถ้าไม่มีใช้ Secret GEMINI_API_KEY
async function getKey(env) { let k = ""; try { if (env.SETTINGS) k = await env.SETTINGS.get("gemini_key"); } catch (e) {} return cleanKey(k || env.GEMINI_API_KEY); }
const cleanKey = k => String(k || "").trim().replace(/^["'\s]+|["'\s]+$/g, "");
function explain(e) {
  const m = String((e && e.message) || e);
  if (/OpenRouter/i.test(m) || e.status === 401 && /user not found|no auth/i.test(m)) return "OpenRouter: " + m.slice(0, 100);
  if (/referer|referrer/i.test(m)) return "คีย์ถูกจำกัดให้ใช้เฉพาะเว็บไซต์ (HTTP referrer) — ต้องเปลี่ยนเป็น None ใน Google Cloud";
  if (/IP address|ip restriction/i.test(m)) return "คีย์ถูกจำกัด IP — ต้องเปลี่ยนเป็น None ใน Google Cloud";
  if (/not valid|API_KEY_INVALID|invalid api key/i.test(m)) return "Google แจ้งว่าคีย์ไม่ถูกต้อง (คัดลอกไม่ครบ หรือคีย์ถูกลบ/สร้างใหม่แล้ว)";
  if (/expired/i.test(m)) return "คีย์หมดอายุ — สร้างคีย์ใหม่ใน AI Studio";
  if (/has not been used|disabled|SERVICE_DISABLED/i.test(m)) return "ยังไม่ได้เปิด Generative Language API ในโปรเจกต์ของคีย์นี้";
  if (/location|region|not supported/i.test(m)) return "ภูมิภาคของเซิร์ฟเวอร์ไม่รองรับ: " + m.slice(0, 80);
  return m.slice(0, 120);
}
async function gErr(r, prefix) {
  const j = await r.json().catch(() => ({}));
  const er = j.error || {}, det = JSON.stringify(er.details || []);
  const e = new Error((prefix ? prefix + ": " : "") + (er.message || ("HTTP " + r.status)));
  e.status = r.status; e.raw = (er.message || "") + " " + det;
  const m = det.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/); e.retry = m ? +m[1] : (r.headers.get("retry-after") ? +r.headers.get("retry-after") : null);
  return e;
}
function explain429(e) {
  const m = String((e && e.raw) || (e && e.message) || "");
  if (/spending cap|spend cap|ai\.studio\/spend/i.test(m)) return "ถึงเพดานค่าใช้จ่ายรายเดือน (Spending cap) ที่ตั้งไว้ใน AI Studio แล้ว — ผู้ดูแลเข้า ai.studio/spend เพื่อเพิ่มเพดาน";
  if (/limit:\s*0\b/i.test(m)) return "โปรเจกต์ของคีย์นี้ไม่มีโควตาสำหรับโมเดลนี้ (limit 0) — เปิด Billing ใน AI Studio (Set up billing) แล้วลองใหม่";
  if (/per.?day|PerDay|daily/i.test(m)) return "โควตารายวันของคีย์ฟรีหมดแล้ว — รอวันใหม่ (เที่ยงคืนเวลาแปซิฟิก ≈ 14:00–15:00 น. ไทย) หรือเปิด Billing";
  if (/per.?minute|PerMinute/i.test(m)) return "เรียกใช้ถี่เกินไป (จำกัดต่อนาที) — รอ 1 นาทีแล้วลองใหม่";
  if (/token/i.test(m)) return "ไฟล์เสียงยาวเกินโควตา token ต่อนาทีของคีย์ฟรี — ตัดคลิปให้สั้นลง หรือเปิด Billing";
  return "Google จำกัดการใช้งาน (HTTP 429): " + m.replace(/\s+/g, " ").slice(0, 120);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: J });

let cache = { at: 0, chain: null };
async function modelChain(key) {
  if (cache.chain && cache.key === key && Date.now() - cache.at < 10 * 60 * 1000) return cache.chain;
  const r = await fetch(API + "/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || ("HTTP " + r.status)); e.status = r.status; throw e; }
  const ids = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent")).map(m => m.name.replace(/^models\//, ""));
  const out = [];
  for (const re of PREF) { const hit = ids.filter(id => re.test(id)).sort().reverse()[0]; if (hit && !out.includes(hit)) out.push(hit); }
  if (!out.length) out.push("gemini-2.5-flash");
  cache = { at: Date.now(), chain: out.slice(0, 3), key };
  return cache.chain;
}

function prompt(lang, hint) {
  const LN = { th: "Thai", en: "English", ja: "Japanese", zh: "Chinese" }[lang];
  return `Transcribe this audio verbatim${LN ? " in " + LN : " in its original language"}. Do NOT translate, summarize or fix grammar. Keep English words, brand names and numbers as spoken (English words in Latin script).
Return JSON only: an array of segments covering the whole audio in order. Each segment: {"start": seconds from the beginning of the audio as a decimal number, "end": seconds as a decimal number, "text": exact words}.
Rules: one short phrase per segment (about 1.5-6 seconds, at most ~15 words); start/end must match when the words are actually spoken; skip silence and music; never invent words.${lang === "th" ? " Use correct Thai spelling; put a single space between phrases like natural Thai writing." : ""}${hint ? "\nNames and terms that appear in the audio (spell exactly like this): " + hint : ""}`;
}

async function uploadFile(key, body, size, mime) {
  const r0 = await fetch(API + "/upload/v1beta/files", {
    method: "POST",
    headers: { "x-goog-api-key": key, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(size), "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" },
    body: JSON.stringify({ file: { display_name: "cmlc-audio" } })
  });
  const url = r0.headers.get("x-goog-upload-url");
  if (!r0.ok) throw await gErr(r0, "อัปโหลดไฟล์ไป Gemini ไม่ได้");
  if (!url) throw new Error("อัปโหลดไฟล์ไป Gemini ไม่ได้ (ไม่มี upload URL)");
  const r1 = await fetch(url, { method: "POST", headers: { "X-Goog-Upload-Command": "upload, finalize", "X-Goog-Upload-Offset": "0", "Content-Length": String(size) }, body });
  const j1 = await r1.json().catch(() => ({}));
  let f = j1.file;
  if (!r1.ok || !f) { const e = new Error("อัปโหลดไฟล์ไม่สำเร็จ (HTTP " + r1.status + ")"); e.status = r1.status; throw e; }
  for (let i = 0; i < 90 && f.state === "PROCESSING"; i++) {
    await new Promise(r => setTimeout(r, 2000));
    const r = await fetch(API + "/v1beta/" + f.name, { headers: { "x-goog-api-key": key } });
    f = await r.json();
  }
  if (!f || f.state === "FAILED") throw new Error("Google ประมวลผลไฟล์เสียงไม่สำเร็จ");
  return f;
}

async function generate(key, model, media, text, strict) {
  const gc = { temperature: 0, maxOutputTokens: 65536 };
  if (strict) {
    gc.responseMimeType = "application/json";
    gc.responseSchema = { type: "ARRAY", items: { type: "OBJECT", properties: { start: { type: "NUMBER" }, end: { type: "NUMBER" }, text: { type: "STRING" } }, required: ["start", "end", "text"] } };
  }
  if (/2\.5-flash/.test(model)) gc.thinkingConfig = { thinkingBudget: 0 };
  const r = await fetch(API + "/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
    method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts: [media, { text }] }], generationConfig: gc })
  });
  if (!r.ok) throw await gErr(r);
  const j = await r.json().catch(() => ({}));
  const out = ((j.candidates || [])[0]?.content?.parts || []).map(p => p.text || "").join("");
  if (!out) throw new Error("ไม่ส่งข้อความกลับ (" + ((j.candidates || [])[0]?.finishReason || j.promptFeedback?.blockReason || "ว่าง") + ")");
  let arr = null;
  try { arr = JSON.parse(out); } catch (e) { const m = out.match(/\[[\s\S]*\]/); try { arr = m ? JSON.parse(m[0]) : null; } catch (_) { arr = null; } }
  const segs = Array.isArray(arr) ? arr : (arr && arr.segments) || [];
  if (!segs.length) throw new Error("รูปแบบผลลัพธ์ไม่ถูกต้อง");
  return segs;
}

/* ---------- OpenRouter (คีย์ขึ้นต้น sk-or-) ---------- */
const OR = "https://openrouter.ai/api/v1";
const OR_PREF = [/^google\/gemini-[\d.]+-transcribe$/, /^google\/gemini-3\.1-flash-lite$/, /^google\/gemini-2\.5-flash$/, /^google\/gemini-2\.5-flash-lite$/, /^google\/gemini-flash/];
const isOR = k => /^sk-or-/.test(k);
let orCache = { at: 0, chain: null };
async function orChain(key) {
  if (orCache.chain && orCache.key === key && Date.now() - orCache.at < 10 * 60 * 1000) return orCache.chain;
  const k = await fetch(OR + "/key", { headers: { Authorization: "Bearer " + key } });
  if (!k.ok) { const j = await k.json().catch(() => ({})); const e = new Error((j.error && j.error.message) || ("OpenRouter HTTP " + k.status)); e.status = k.status; throw e; }
  const r = await fetch(OR + "/models");
  const j = await r.json().catch(() => ({}));
  const list = (j.data || []).filter(m => /^google\/gemini/.test(m.id) && ((m.architecture && m.architecture.input_modalities) || []).includes("audio")).map(m => m.id);
  const out = [];
  for (const re of OR_PREF) { const hit = list.filter(id => re.test(id) && !/:/.test(id)).sort().reverse()[0]; if (hit && !out.includes(hit)) out.push(hit); }
  if (!out.length) out.push("google/gemini-2.5-flash");
  orCache = { at: Date.now(), chain: out.slice(0, 3), key };
  return orCache.chain;
}
function b64(buf) { const u8 = new Uint8Array(buf); let s = ""; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); }
function fmtOf(mime) { return /wav/.test(mime) ? "wav" : /mp4|m4a|aac/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : /flac/.test(mime) ? "flac" : "mp3"; }
async function orGenerate(key, model, data, fmt, text) {
  const r = await fetch(OR + "/chat/completions", {
    method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "HTTP-Referer": "https://bca-visualstudio.pages.dev", "X-Title": "CMLC Audiogram" },
    body: JSON.stringify({ model, temperature: 0, max_tokens: 32000, messages: [{ role: "user", content: [{ type: "text", text }, { type: "input_audio", input_audio: { data, format: fmt } }] }] })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = new Error((j.error && j.error.message) || ("OpenRouter HTTP " + r.status)); e.status = r.status || (j.error && j.error.code); throw e; }
  const out = ((j.choices || [])[0]?.message?.content) || "";
  const txt = Array.isArray(out) ? out.map(p => p.text || "").join("") : String(out);
  let arr = null;
  try { arr = JSON.parse(txt); } catch (e) { const m = txt.match(/\[[\s\S]*\]/); try { arr = m ? JSON.parse(m[0]) : null; } catch (_) { arr = null; } }
  const segs = Array.isArray(arr) ? arr : (arr && arr.segments) || [];
  if (!segs.length) throw new Error("รูปแบบผลลัพธ์ไม่ถูกต้อง");
  return segs;
}

export async function onRequestGet({ env }) {
  const key = await getKey(env);
  if (!key) return json({ ok: false, configured: false, message: "ผู้ดูแลยังไม่ได้ตั้งค่า API" });
  try { const chain = isOR(key) ? await orChain(key) : await modelChain(key); return json({ ok: true, configured: true, model: chain[0], via: isOR(key) ? "openrouter" : "google" }); }
  catch (e) {
    const fp = key.slice(0, 4) + "… ยาว " + key.length + " ตัว";
    let tip = "";
    if (isOR(key)) tip = " · ผ่าน OpenRouter (ตรวจว่าคีย์ยังใช้ได้และมีเครดิต)";
    else if (/^sk-/.test(key)) tip = " · คีย์นี้ไม่ใช่ของ Gemini (ดูเหมือนคีย์ OpenAI)";
    else if (!/^(AQ\.|AIza)/.test(key)) tip = " · คีย์ Google AI Studio ควรขึ้นต้นด้วย AQ. หรือ AIza";
    return json({ ok: false, configured: true, message: explain(e) + " [คีย์ในระบบ: " + fp + tip + "]", detail: String(e.message || e).slice(0, 300) });
  }
}

export async function onRequestPost({ request, env }) {
  const key = await getKey(env);
  if (!key) return json({ error: "ผู้ดูแลยังไม่ได้ตั้งค่า GEMINI_API_KEY" }, 503);
  const size = +(request.headers.get("Content-Length") || 0);
  if (!size) return json({ error: "ไม่มีไฟล์เสียง" }, 400);
  if (size > 95 * 1024 * 1024) return json({ error: "ไฟล์ใหญ่เกิน 95 MB" }, 413);
  const mime = (request.headers.get("Content-Type") || "audio/mpeg").split(";")[0];
  const lang = (request.headers.get("X-Transcription-Language") || "th").trim();
  let hint = ""; try { hint = decodeURIComponent(request.headers.get("X-Transcription-Hint") || "").slice(0, 500); } catch (e) {}
  let file = null;
  try {
    if (isOR(key)) {
      if (size > 20 * 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 20 MB (ผ่าน OpenRouter) — ตัดคลิปให้สั้นลง");
      const chainO = await orChain(key), data = b64(await request.arrayBuffer()), fmt = fmtOf(mime), text = prompt(lang, hint);
      let lastO = null;
      for (const model of chainO) {
        try { const segments = await orGenerate(key, model, data, fmt, text); return json({ model, segments, via: "openrouter" }); }
        catch (e) { lastO = e; if (e.status === 401 || e.status === 403) throw new Error("OpenRouter ปฏิเสธคีย์ (คีย์ผิด/ถูกยกเลิก)"); if (e.status === 402) throw new Error("เครดิต OpenRouter หมด — เติมเครดิตก่อน"); if (e.status === 429) throw new Error("OpenRouter จำกัดการใช้งาน ลองใหม่ภายหลัง"); }
      }
      throw lastO || new Error("ถอดเสียงไม่สำเร็จ");
    }
    const chain = await modelChain(key);
    const buf = await request.arrayBuffer();
    const mt = /^(audio|video)\//.test(mime) ? mime : "audio/mpeg";
    // ไฟล์ไม่เกิน 14 MB ส่งแนบตรง (1 คำขอ) · ใหญ่กว่านั้นใช้ Files API
    let media;
    if (buf.byteLength <= 14 * 1024 * 1024) media = { inline_data: { mime_type: mt, data: b64(buf) } };
    else {
      try { file = await uploadFile(key, buf, buf.byteLength, mt); }
      catch (e) { if (e.status === 429) { if (e.retry && e.retry <= 15) { await sleep(e.retry * 1000 + 300); file = await uploadFile(key, buf, buf.byteLength, mt); } else throw new Error(explain429(e)); } else throw e; }
      media = { file_data: { mime_type: file.mimeType, file_uri: file.uri } };
    }
    const text = prompt(lang, hint);
    let last = null, last429 = null;
    for (const model of chain) {
      for (const strict of [true, false]) {
        try { const segments = await generate(key, model, media, text, strict); return json({ model, segments }); }
        catch (e) {
          last = e;
          if (e.status === 401 || e.status === 403 || /API key/i.test(e.message)) throw new Error(explain(e));
          if (e.status === 429) {
            last429 = e;
            if (e.retry && e.retry <= 12) { await sleep(e.retry * 1000 + 300); try { const segments = await generate(key, model, media, text, strict); return json({ model, segments }); } catch (e2) { last429 = e2.status === 429 ? e2 : last429; } }
            break; // โควตาแยกตามโมเดล → ลองโมเดลถัดไป
          }
          if (!strict || !(e.status === 400 || /รูปแบบ/.test(e.message))) break;
        }
      }
    }
    if (last429) throw new Error(explain429(last429));
    throw last || new Error("ถอดเสียงไม่สำเร็จ");
  } catch (e) {
    return json({ error: String((e && e.message) || e).slice(0, 200) }, 502);
  } finally {
    if (file && file.name) { try { await fetch(API + "/v1beta/" + file.name, { method: "DELETE", headers: { "x-goog-api-key": key } }); } catch (e) {} }
  }
}
