export async function onRequest({ request }) {
  const cors = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json; charset=utf-8" };
  const url = new URL(request.url);
  if (url.searchParams.has("audio")) {
    const src = url.searchParams.get("audio");
    let parsed;
    try { parsed = new URL(src); } catch { return new Response(JSON.stringify({ error: "ที่อยู่ไฟล์เสียงไม่ถูกต้อง" }), { status: 400, headers: cors }); }
    if (parsed.protocol !== "https:") return new Response(JSON.stringify({ error: "รองรับเฉพาะ HTTPS" }), { status: 400, headers: cors });
    const upstream = await fetch(parsed.toString(), { redirect: "manual", headers: { "User-Agent": "Audiogram/1.0" } });
    if (!upstream.ok) return new Response(JSON.stringify({ error: "โหลดไฟล์เสียงจากผู้ให้บริการไม่สำเร็จ" }), { status: 502, headers: cors });
    const size = Number(upstream.headers.get("content-length") || 0);
    if (size > 120 * 1024 * 1024) return new Response(JSON.stringify({ error: "ไฟล์เสียงใหญ่เกิน 120 MB" }), { status: 413, headers: cors });
    const type = upstream.headers.get("content-type") || "audio/mpeg";
    if (!type.startsWith("audio/") && !type.includes("octet-stream")) return new Response(JSON.stringify({ error: "ลิงก์นี้ไม่ใช่ไฟล์เสียง" }), { status: 415, headers: cors });
    const headers = new Headers({ "Content-Type": type, "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
    const len = upstream.headers.get("content-length"); if (len) headers.set("Content-Length", len);
    return new Response(upstream.body, { headers });
  }
  if (request.method !== "GET") return new Response(JSON.stringify({ error: "method" }), { status: 405, headers: cors });
  const q = (url.searchParams.get("q") || "").trim();
  if (!q) return new Response(JSON.stringify({ error: "กรุณาระบุคำค้น" }), { status: 400, headers: cors });
  try {
    const search = await fetch("https://itunes.apple.com/search?" + new URLSearchParams({ term: q, entity: "podcast", limit: "5" }));
    if (!search.ok) throw new Error("Apple Podcasts ค้นหาไม่สำเร็จ");
    const data = await search.json();
    const shows = (data.results || []).slice(0, 5);
    const all = await Promise.all(shows.map(async show => {
      if (!show.feedUrl || !/^https:\/\//i.test(show.feedUrl)) return null;
      const res = await fetch(show.feedUrl, { headers: { "User-Agent": "Audiogram/1.0" } });
      if (!res.ok) return null;
      const xml = await res.text();
      const episodes = [];
      for (const block of xml.match(/<item\b[\s\S]*?<\/item>/gi) || []) {
        const enc = block.match(/<enclosure\b[^>]*\burl=["']([^"']+)["'][^>]*>/i);
        if (!enc) continue;
        const title = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
        const date = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
        episodes.push({ title: decode((title?.[1] || "ตอนใหม่").trim()), date: (date?.[1] || "").trim(), audioUrl: enc[1].replaceAll("&amp;", "&"), image: show.artworkUrl600 || show.artworkUrl100 || "" });
        if (episodes.length >= 8) break;
      }
      return { episodes };
    }));
    const episodes = all.flatMap(x => x?.episodes || []).slice(0, 20);
    return new Response(JSON.stringify({ episodes }), { headers: cors });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message || "ค้นหาพอดแคสต์ไม่สำเร็จ" }), { status: 502, headers: cors });
  }
}
function decode(s) { return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'"); }
