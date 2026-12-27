// Puts the same demo project ("Demo") into every video editor on the homepage. Start with: node tests/demo-projects.mjs [NN ...]
// The homepage must run. Files come from homepage/data/demo (the clips and sounds GPT Persistent made for its own demo film).
import fs from "node:fs";
const dir = new URL("../homepage/data/demo/", import.meta.url);
const CLIPS = ["Summit", "Pine Road", "The Trail", "Glacier Lake", "Ridgeline", "Golden Hour", "Cloud Cover", "Ascent"].map((n) => `${n}.mp4`);
const LENGTH = { "Golden Hour.mp4": 8 }; // GPT Extra high has its own, shorter clip with this name
const SOUNDS = ["Alpenglow.m4a", "Mountain wind.m4a"];
const nrs = process.argv.slice(2).length ? process.argv.slice(2) : Array.from({ length: 23 }, (_, i) => String(i + 1).padStart(2, "0"));

for (const nr of nrs) {
  const base = `http://127.0.0.1:52${nr}`, t = Date.now();
  const call = async (method, path, body, type = "application/json") => {
    const r = await fetch(base + path, { method, body, headers: body ? { "content-type": type } : {} });
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.status === 204 ? null : r.json();
  };
  try {
    if ((await call("GET", "/api/projects")).projects.some((p) => p.name === "Demo")) { console.log(nr, "already has a Demo"); continue; }
    const media = {}, have = (await call("GET", "/api/media")).media;
    for (const n of [...CLIPS, ...SOUNDS]) media[n] = have.find((m) => m.name === n && (!LENGTH[n] || Math.round(m.duration) === LENGTH[n])) ?? (await call("POST", `/api/media?name=${encodeURIComponent(n)}`, fs.readFileSync(new URL(encodeURIComponent(n), dir)), "application/octet-stream"));
    let at = 0;
    const clips = CLIPS.map((n, i) => {
      const len = Math.floor(media[n].duration) - 1, c = { id: `demo-c${i}`, mediaId: media[n].id, start: at, in: 0, out: len, volume: 1, fadeIn: i ? 0 : 0.5, fadeOut: i === CLIPS.length - 1 ? 1 : 0 };
      at += len;
      return c;
    });
    const sound = (id, n, start, volume, fadeIn, fadeOut) => ({ id, mediaId: media[n].id, start, in: 0, out: Math.min(Math.floor(media[n].duration), at - start), volume, fadeIn, fadeOut });
    const audio = [sound("demo-a0", SOUNDS[0], 0, 0.8, 0.5, 2), sound("demo-a1", SOUNDS[1], at - 24, 0.7, 2, 2)];
    const title = (id, text, start, end, y, size) => ({ id, text, start, end, x: 0.5, y, size, color: "#ffffff" });
    const titles = [title("demo-t0", "ALPINE ESCAPE", 0.5, 5, 0.5, 0.13), title("demo-t1", "Into the wild", 14, 18, 0.82, 0.07), title("demo-t2", "THE END", at - 4, at - 0.5, 0.5, 0.1)];
    const p = await call("POST", "/api/projects", JSON.stringify({ name: "Demo", width: 1920, height: 1080, fps: 30, clips, audio, titles }));
    console.log(nr, "ok", `${p.clips.length} clips, ${p.audio.length} sounds, ${p.titles.length} titles, ${at} s long, took ${((Date.now() - t) / 1000).toFixed(1)} s`, p.id);
  } catch (e) { console.log(nr, "FAILED", e.message); }
}
