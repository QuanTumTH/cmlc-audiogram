// Cloudflare Pages Function: หน้าผู้ดูแล (admin) สำหรับตั้งค่า API Key ของระบบ
// ต้องมี: Secret ADMIN_PASSWORD + KV binding ชื่อ SETTINGS (สร้างด้วย setup-admin.ps1)
// ทุกคำขอต้องส่งรหัสผ่านใน header "X-Admin-Password" (ผ่าน HTTPS) · ผิดเกิน 5 ครั้ง ล็อก 15 นาที
const J = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: J });
const cleanKey = k => String(k || "").trim().replace(/^["'\s]+|["'\s]+$/g, "");

async function sha(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join(""); }
async function same(a, b) { const [x, y] = await Promise.all([sha(a), sha(b)]); let r = 0; for (let i = 0; i < x.length; i++) r |= x.charCodeAt(i) ^ y.charCodeAt(i); return r === 0; }
const fingerprint = k => k ? (k.slice(0, 4) + "…" + k.slice(-4) + " (" + k.length + " ตัว)") : "";
// Google AI Studio: แบบใหม่ "AQ." (Auth key) หรือแบบเดิม "AIza" · OpenRouter: "sk-or-"
const kindOf = k => /^sk-or-/.test(k) ? "openrouter" : /^sk-/.test(k) ? "unknown" : (k ? "google" : "unknown");

async function checkKey(key) {
  const kind = kindOf(key);
  if (kind === "google") {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=5", { headers: { "x-goog-api-key": key } });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, kind } : { ok: false, kind, message: (j.error && j.error.message) || ("HTTP " + r.status) };
  }
  if (kind === "openrouter") {
    const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: "Bearer " + key } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, kind, message: (j.error && j.error.message) || ("HTTP " + r.status) };
    const d = j.data || {};
    return { ok: true, kind, credit: d.limit_remaining != null ? d.limit_remaining : null, usage: d.usage != null ? d.usage : null };
  }
  return { ok: false, kind, message: "รูปแบบคีย์ไม่ถูกต้อง — ต้องเป็นคีย์ Google AI Studio (AQ. หรือ AIza) หรือ sk-or- (OpenRouter)" };
}

async function guard(request, env) {
  if (!env.ADMIN_PASSWORD) return json({ error: "ยังไม่ได้ตั้งรหัสผ่านผู้ดูแล (Secret ADMIN_PASSWORD) — รัน setup-admin.ps1" }, 503);
  if (!env.SETTINGS) return json({ error: "ยังไม่ได้เชื่อม KV ชื่อ SETTINGS — รัน setup-admin.ps1" }, 503);
  const ip = request.headers.get("CF-Connecting-IP") || "x", fk = "fail:" + ip;
  const fails = +(await env.SETTINGS.get(fk) || 0);
  if (fails >= 5) return json({ error: "ใส่รหัสผิดหลายครั้ง — ล็อก 15 นาที" }, 429);
  const pw = request.headers.get("X-Admin-Password") || "";
  if (!pw || !(await same(pw, env.ADMIN_PASSWORD))) {
    await env.SETTINGS.put(fk, String(fails + 1), { expirationTtl: 900 });
    return json({ error: "รหัสผ่านไม่ถูกต้อง" + (fails + 1 >= 5 ? " — ล็อก 15 นาที" : ` (เหลือ ${4 - fails} ครั้ง)`) }, 401);
  }
  if (fails) await env.SETTINGS.delete(fk);
  return null;
}

async function status(env) {
  const stored = cleanKey(await env.SETTINGS.get("gemini_key")), envKey = cleanKey(env.GEMINI_API_KEY);
  const key = stored || envKey, source = stored ? "admin" : (envKey ? "cloudflare-secret" : "none");
  const res = { source, fingerprint: fingerprint(key), kind: key ? kindOf(key) : null, updated: await env.SETTINGS.get("gemini_key_updated") };
  if (key) Object.assign(res, { check: await checkKey(key).catch(e => ({ ok: false, message: String(e.message || e) })) });
  return res;
}

export async function onRequestGet({ request, env }) {
  const g = await guard(request, env); if (g) return g;
  return json({ ok: true, ...(await status(env)) });
}

export async function onRequestPost({ request, env }) {
  const g = await guard(request, env); if (g) return g;
  let body = {}; try { body = await request.json(); } catch (e) {}
  if (body.action === "setKey") {
    const key = cleanKey(body.key);
    if (!key) return json({ error: "ใส่ API Key ก่อน" }, 400);
    const c = await checkKey(key).catch(e => ({ ok: false, message: String(e.message || e) }));
    if (!c.ok) return json({ error: "คีย์ใช้ไม่ได้: " + (c.message || "ไม่ทราบสาเหตุ"), check: c }, 400);
    await env.SETTINGS.put("gemini_key", key);
    await env.SETTINGS.put("gemini_key_updated", new Date().toISOString());
    return json({ ok: true, saved: true, ...(await status(env)) });
  }
  if (body.action === "clearKey") {
    await env.SETTINGS.delete("gemini_key");
    await env.SETTINGS.delete("gemini_key_updated");
    return json({ ok: true, cleared: true, ...(await status(env)) });
  }
  return json({ error: "action ไม่ถูกต้อง" }, 400);
}
