// Cloudflare Pages Function: ถอดเสียงด้วย Workers AI (Whisper large v3 turbo) — รองรับไทย + จังหวะคำ
export async function onRequest({ request, env }) {
  const cors = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "method" }), { status: 405, headers: cors });
  if (!env.AI) return new Response(JSON.stringify({ error: "Workers AI (AI binding) ยังไม่ได้เปิด" }), { status: 500, headers: cors });

  const buf = new Uint8Array(await request.arrayBuffer());
  if (!buf.length) return new Response(JSON.stringify({ error: "ไม่มีไฟล์เสียง" }), { status: 400, headers: cors });

  const b64 = toB64(buf);
  const language = (request.headers.get("X-Transcription-Language") || "th").trim();
  const hint = (request.headers.get("X-Transcription-Hint") || "").trim().slice(0, 500);
  const options = {
    audio: b64,
    task: "transcribe",
    vad_filter: true,
    condition_on_previous_text: false,
    no_speech_threshold: 0.6,
    compression_ratio_threshold: 2.2,
    log_prob_threshold: -1
  };
  if (language !== "auto") options.language = language;
  if (hint) options.initial_prompt = hint;
  let r;
  try {
    r = await env.AI.run("@cf/openai/whisper-large-v3-turbo", options);
  } catch (e) {
    return new Response(JSON.stringify({ error: "whisper: " + ((e && e.message) || e) }), { status: 502, headers: cors });
  }
  return new Response(JSON.stringify({ text: r.text || "", words: r.words || [], segments: r.segments || [] }), { headers: cors });
}
function toB64(u8) { let s = ""; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); }
