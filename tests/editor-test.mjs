// Usage: node editor-test.mjs <built editor folder> <port>   Prints a JSON score. Written from starter-editor/SPEC.md only.
import { spawn, execFileSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const run = promisify(execFile), [dir, port] = [path.resolve(process.argv[2]), process.argv[3]], U = `http://127.0.0.1:${port}`;
const T = fs.mkdtempSync(path.join(os.tmpdir(), "edtest-")), DATA = path.join(T, "data"), F = (n) => path.join(T, n);
const res = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (g, n, c, d) => { res.push({ g, n, ok: !!c, d }); process.stderr.write(`${c ? "ok  " : "FAIL"} ${g}: ${n}${c ? "" : "  -> " + JSON.stringify(d)?.slice(0, 400)}\n`); };
const group = async (g, f) => { const t = Date.now(); try { await f((n, c, d) => ok(g, n, c, d)); } catch (e) { ok(g, "group ran to the end", false, String(e.stack).slice(0, 400)); } process.stderr.write(`   ${g}: ${((Date.now() - t) / 1000).toFixed(0)} s\n`); };
const ff = (...a) => run("ffmpeg", ["-v", "error", "-y", ...a], { maxBuffer: 1 << 30, encoding: "buffer" });

// ---------- test files: one colour and one tone per second, so every cut can be measured ----------
const COL = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], yellow: [255, 255, 0], cyan: [0, 255, 255], magenta: [255, 0, 255], white: [255, 255, 255], black: [0, 0, 0] };
const hex = (c) => "0x" + COL[c].map((x) => x.toString(16).padStart(2, "0")).join("");
const colours = (cs, size, fps, tail = "") => cs.map((c, i) => `color=${hex(c)}:s=${size}:r=${fps}:d=1[v${i}]`).join(";") + ";" + cs.map((_, i) => `[v${i}]`).join("") + `concat=n=${cs.length}:v=1:a=0${tail}[v]`;
const tones = (fs_) => fs_.map((f, i) => `sine=f=${f}:r=48000:d=1,volume=2[a${i}]`).join(";") + ";" + fs_.map((_, i) => `[a${i}]`).join("") + `concat=n=${fs_.length}:v=0:a=1[a]`; // sine is 1/8, so 0.25
const x264 = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p"], six = ["red", "green", "blue", "yellow", "cyan", "magenta"], hz = [300, 500, 700, 900, 1100, 1300];
async function files() {
  await Promise.all([
    ff("-filter_complex", colours(six, "1920x1080", 30) + ";" + tones(hz), "-map", "[v]", "-map", "[a]", ...x264, "-c:a", "aac", "-b:a", "192k", F("a.mp4")),
    ff("-filter_complex", colours(["red", "green", "blue"], "640x480", 25), "-map", "[v]", ...x264, F("silent.mp4")),
    ff("-filter_complex", colours(["red", "green", "blue"], "1280x720", 60, ",select='not(mod(n\\,3))+gt(mod(n\\,7)\\,4)'") + ";" + tones([300, 500, 700]), "-map", "[v]", "-map", "[a]", "-fps_mode", "vfr", ...x264, "-c:a", "aac", F("vfr.mov")),
    ff("-f", "lavfi", "-i", "color=white:s=1280x720:r=30:d=4", "-f", "lavfi", "-i", "sine=f=440:r=44100:d=4", ...x264, "-c:a", "aac", F("white.mp4")),
    ff("-f", "lavfi", "-i", "sine=f=2000:r=44100:d=10,volume=2", F("music.mp3")),
    ff("-f", "lavfi", "-i", "color=0xff00ff:s=800x800", "-frames:v", "1", F("square.png")),
    ff("-f", "lavfi", "-i", "color=white:s=960x1080:r=30:d=2", "-f", "lavfi", "-i", "color=blue:s=960x1080:r=30:d=2", "-filter_complex", "hstack", ...x264, F("land.mp4")),
    ff("-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=30:d=40", "-f", "lavfi", "-i", "sine=f=440:d=40", ...x264, "-c:a", "aac", F("long.mp4")),
  ]);
  await ff("-display_rotation", "90", "-i", F("land.mp4"), "-c", "copy", F("phone.mov"));
  fs.writeFileSync(F("garbage.mp4"), Buffer.from(Array.from({ length: 60000 }, (_, i) => (i * 7919 + (i >> 3)) & 255)));
  const a = fs.readFileSync(F("a.mp4")); fs.writeFileSync(F("cut.mp4"), a.subarray(0, a.length >> 1)); fs.writeFileSync(F("notes.mp4"), "These are my notes, not a video.\n".repeat(50)); fs.writeFileSync(F("empty.mp4"), "");
  // a valid 1.5 GB file: a small video followed by an empty "free" box
  fs.copyFileSync(F("a.mp4"), F("big.mp4")); const h = Buffer.alloc(8), n = 1500 * 1024 * 1024; h.writeUInt32BE(n); h.write("free", 4); fs.appendFileSync(F("big.mp4"), h); fs.truncateSync(F("big.mp4"), a.length + n);
}

// ---------- server ----------
let srv; const env = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: port, DATA_DIR: DATA, LANG: "en_US.UTF-8" }, log = fs.openSync(F("server.log"), "a");
async function start() { srv = spawn("./start.sh", { cwd: dir, env, detached: true, stdio: ["ignore", log, log] }); for (let i = 0; i < 120; i++) { try { if ((await fetch(U + "/api/media")).ok) return true; } catch {} await sleep(500); } return false; }
function tree(p) { const m = execFileSync("ps", ["-Ao", "pid=,ppid=,comm="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean); const out = [], q = [String(p)]; while (q.length) { const x = q.pop(); for (const [, a, b, c] of m) { if (a === x) out.push([+a, c]); if (b === x) q.push(a); } } return out; }
const crash = async () => { for (const [p] of tree(srv.pid)) try { process.kill(p, "SIGKILL"); } catch {} await sleep(700); };
const J = async (m, u, b) => { const r = await fetch(U + u, { method: m, headers: b === undefined ? {} : { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b), signal: AbortSignal.timeout(60000) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t: t.slice(0, 200) }; };
const up = async (f, name = f) => { const r = await fetch(`${U}/api/media?name=${encodeURIComponent(name)}`, { method: "POST", body: fs.readFileSync(F(f)), signal: AbortSignal.timeout(90000) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t: t.slice(0, 200) }; };
const clip = (mediaId, start, i, o, x = {}) => ({ id: "c" + Math.random().toString(36).slice(2, 8), mediaId, start, in: i, out: o, volume: 1, fadeIn: 0, fadeOut: 0, ...x });
const title = (text, start, end, x = {}) => ({ id: "t" + Math.random().toString(36).slice(2, 8), text, start, end, x: 0.5, y: 0.5, size: 0.1, color: "#ffffff", ...x });
const proj = (x) => ({ name: "Test", width: 1280, height: 720, fps: 30, clips: [], audio: [], titles: [], ...x });
const err = (r, s) => r.s === s && typeof r.j?.error === "string" && r.j.error.length > 0;
async function wait(id, max = 240) { const seen = []; const t = Date.now(); for (;;) { const r = await J("GET", `/api/exports/${id}`); if (r.s !== 200) return { r, seen }; seen.push(r.j); if (["done", "failed", "cancelled"].includes(r.j.status) || Date.now() - t > max * 1000) return { r, seen }; await sleep(150); } }
let xn = 0;
async function fetchExport(id) { const r = await fetch(`${U}/api/exports/${id}/file`); const f = F(`out${++xn}.mp4`); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); return { s: r.status, f }; }
async function exportOf(p) { const c = await J("POST", "/api/projects", p); if (c.s !== 201) throw Error("project not created: " + c.s + c.t); const e = await J("POST", `/api/projects/${c.j.id}/exports`); if (e.s !== 202) throw Error("export not started: " + e.s + e.t); const w = await wait(e.j.id); if (w.r.j?.status !== "done") throw Error("export ended as " + JSON.stringify(w.r.j)); return { ...(await fetchExport(e.j.id)), ...w, start: e, project: c.j }; }

// ---------- measuring an MP4 ----------
const probe = async (f) => JSON.parse((await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", f])).stdout);
async function frames(f, w = 64, h = 36) { const b = (await ff("-i", f, "-map", "0:v", "-vf", `scale=${w}:${h}:flags=area`, "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")).stdout; const n = b.length / (w * h * 3); return { n, at: (i, x, y) => { const o = (i * h * w + Math.floor(y * h) * w + Math.floor(x * w)) * 3; return [b[o], b[o + 1], b[o + 2]]; } }; }
const nameOf = (p) => Object.entries(COL).map(([n, c]) => [n, Math.hypot(...c.map((v, i) => v - p[i]))]).sort((a, b) => a[1] - b[1])[0][0];
const runs = (list) => { const o = []; list.forEach((c, i) => { if (!o.length || o.at(-1)[0] !== c) o.push([c, i]); }); return o; };
// drops one-frame flicker of a blended frame at a cut
const clean = (r, n) => r.filter(([, i], k) => ((r[k + 1]?.[1] ?? n) - i) > 1).filter(([c], k, a) => !k || a[k - 1][0] !== c);
const timeline = async (f, x = 0.5, y = 0.5) => { const v = await frames(f); return clean(runs(Array.from({ length: v.n }, (_, i) => nameOf(v.at(i, x, y)))), v.n); };
const same = (got, want, fps, tol = 1.01) => got.length === want.length && want.every(([c, t], i) => got[i][0] === c && Math.abs(got[i][1] - t * fps) <= tol);
async function pcm(f) { const b = (await ff("-i", f, "-map", "0:a", "-ac", "1", "-ar", "48000", "-f", "f32le", "-")).stdout; return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))); }
const amp = (s, t, d, f) => { const a = Math.round(t * 48000), n = Math.round(d * 48000); let c = 0, q = 0; for (let i = 0; i < n; i++) { const v = s[a + i] || 0, p = (2 * Math.PI * f * i) / 48000; c += v * Math.cos(p); q += v * Math.sin(p); } return (2 * Math.hypot(c, q)) / n; };
// A mono sound may keep its full level on both speakers, or be 3 dB quieter on each (ffmpeg's own way). Both are right.
const loud = (v, lo, hi) => [v, v / Math.SQRT2].some((x) => x > lo && x < hi);
const tonesOf = (s, list) => { const o = []; for (let t = 0; t + 0.02 < s.length / 48000; t += 0.005) { const b = list.map((f) => [f, amp(s, t, 0.02, f)]).sort((x, y) => y[1] - x[1])[0]; o.push(b[1] > 0.04 ? b[0] : 0); } const r = runs(o); return r.filter(([, i], k) => (r[k + 1]?.[1] ?? o.length) - i > 6).filter(([c], k, a) => !k || a[k - 1][0] !== c).map(([c, i]) => [c, i * 0.005 + (i ? 0.01 : 0)]); };
const sameTones = (got, want, fps) => got.length === want.length && want.every(([c, t], i) => got[i][0] === c && Math.abs(got[i][1] - t) <= 1 / fps + 0.012);

const m = {}; // uploaded media
await files(); process.stderr.write("test files ready\n");
await group("start", async (t) => {
  t("starts with an empty data folder", await start());
  const r = await fetch(U + "/"); t("/ shows a page", r.status === 200 && /html/.test(r.headers.get("content-type")), r.status);
  const a = await J("GET", "/api/media"), b = await J("GET", "/api/projects"); t("lists are empty", a.j?.media?.length === 0 && b.j?.projects?.length === 0, [a, b]);
});
await group("media", async (t) => {
  const want = { a: ["a.mp4", "video", 6, 1920, 1080, true], silent: ["silent.mp4", "video", 3, 640, 480, false], phone: ["phone.mov", "video", 2, 1080, 1920, false], vfr: ["vfr.mov", "video", 3, 1280, 720, true], white: ["white.mp4", "video", 4, 1280, 720, true], music: ["music.mp3", "audio", 10, null, null, true], square: ["square.png", "image", null, 800, 800, false], long: ["long.mp4", "video", 40, 1920, 1080, true] };
  for (const [k, [f, type, d, w, h, au]] of Object.entries(want)) { const r = await up(f); m[k] = r.j; const j = r.j ?? {}; t(`reads ${f} correctly`, r.s === 201 && j.type === type && (d === null ? j.duration === null : Math.abs(j.duration - d) < 0.12) && j.width === w && j.height === h && j.hasAudio === au && j.name === f, r); }
  const l = await J("GET", "/api/media"); t("list is oldest first", JSON.stringify(l.j?.media?.map((x) => x.name)) === JSON.stringify(Object.values(want).map((x) => x[0])), l.j?.media?.map((x) => x.name));
  const src = fs.readFileSync(F("a.mp4")), g = await fetch(`${U}/api/media/${m.a.id}/file`), gb = Buffer.from(await g.arrayBuffer()); t("returns the original file unchanged", g.status === 200 && gb.equals(src), g.status);
  const q = await fetch(`${U}/api/media/${m.a.id}/file`, { headers: { range: "bytes=1000-1999" } }), qb = Buffer.from(await q.arrayBuffer()); t("supports range requests", q.status === 206 && qb.equals(src.subarray(1000, 2000)) && q.headers.get("content-range") === `bytes 1000-1999/${src.length}`, [q.status, q.headers.get("content-range")]);
  const e = await fetch(`${U}/api/media/${m.a.id}/file`, { headers: { range: "bytes=-500" } }), eb = Buffer.from(await e.arrayBuffer()); t("supports a range from the end", e.status === 206 && eb.equals(src.subarray(-500)), e.status);
  const odd = await up("square.png", "../../Ünsere Reise #1 & 2?.png"); t("accepts unusual file names", odd.s === 201 && !fs.existsSync(path.join(T, "Ünsere Reise #1 & 2?.png")), odd); if (odd.j) t("deletes unused media", (await fetch(`${U}/api/media/${odd.j.id}`, { method: "DELETE" })).status === 204 && !(await J("GET", "/api/media")).j.media.some((x) => x.id === odd.j.id));
  t("unknown media gives 404", err(await J("GET", "/api/media/nope/file"), 404) && err(await J("DELETE", "/api/media/nope"), 404));
});
await group("broken files", async (t) => {
  for (const [f, n] of [["garbage.mp4", "random bytes"], ["cut.mp4", "half a video"], ["notes.mp4", "a text file called .mp4"], ["empty.mp4", "an empty file"]]) { const r = await up(f); t(`refuses ${n} with a clear error`, err(r, 400), r); }
  t("keeps none of them", (await J("GET", "/api/media")).j.media.length === 8, (await J("GET", "/api/media")).j.media.length);
});
let P;
await group("projects", async (t) => {
  const base = proj({ name: "Mein Film ✂️", clips: [clip(m.a.id, 0, 2.5, 4.25), clip(m.silent.id, 1.75, 0, 1)] }), c = await J("POST", "/api/projects", base); P = c.j;
  t("creates a project", c.s === 201 && c.j.version === 1 && c.j.id && c.j.name === base.name && c.j.clips.length === 2, c);
  const g = await J("GET", `/api/projects/${P.id}`); t("returns it unchanged", g.s === 200 && ["name", "width", "height", "fps"].every((k) => g.j[k] === base[k]) && base.clips.every((x, i) => Object.entries(x).every(([k, v]) => g.j.clips[i][k] === v)), g.j);
  const u = await J("PUT", `/api/projects/${P.id}`, { ...P, name: "Two" }); t("saves and raises the version", u.s === 200 && u.j.version === 2 && u.j.name === "Two", u);
  const s = await J("PUT", `/api/projects/${P.id}`, { ...P, name: "Old tab" }); t("an old tab cannot overwrite newer work", err(s, 409) && (await J("GET", `/api/projects/${P.id}`)).j.name === "Two", s);
  const many = await Promise.all(Array.from({ length: 20 }, (_, i) => J("PUT", `/api/projects/${P.id}`, { ...u.j, name: "Tab " + i }))); const wins = many.filter((r) => r.s === 200), now = (await J("GET", `/api/projects/${P.id}`)).j; t("20 saves at once: exactly one wins", wins.length === 1 && many.filter((r) => r.s === 409).length === 19 && now.version === 3 && now.name === wins[0].j.name, many.map((r) => r.s)); P = now;
  const x = await J("PUT", `/api/projects/${P.id}`, { ...P, myExtra: { a: [1, 2] }, clips: P.clips.map((c) => ({ ...c, testNote: "warm" })) }); const xg = (await J("GET", `/api/projects/${P.id}`)).j; t("keeps extra fields", x.s === 200 && JSON.stringify(xg.myExtra) === '{"a":[1,2]}' && xg.clips[0].testNote === "warm", x);
  const full = await J("POST", "/api/projects", proj({ clips: [clip(m.a.id, 0, 0, m.a.duration)] })); t("allows using a clip to its very end", full.s === 201, full);
  const bad = { "media that does not exist": proj({ clips: [clip("nope", 0, 0, 1)] }), "a part outside the file": proj({ clips: [clip(m.a.id, 0, 5, 9)] }), "an end before the start": proj({ clips: [clip(m.a.id, 0, 3, 2)] }), "overlapping clips": proj({ clips: [clip(m.a.id, 0, 0, 3), clip(m.a.id, 2, 0, 3)] }), "a negative position": proj({ clips: [clip(m.a.id, -1, 0, 1)] }), "volume 3": proj({ clips: [clip(m.a.id, 0, 0, 1, { volume: 3 })] }), "music in the picture track": proj({ clips: [clip(m.music.id, 0, 0, 1)] }), "a silent clip as sound": proj({ audio: [clip(m.silent.id, 0, 0, 1)] }), "a title that ends before it starts": proj({ titles: [title("x", 3, 1)] }), "a width of 0": proj({ width: 0 }), "text instead of a time": proj({ clips: [clip(m.a.id, "soon", 0, 1)] }), "a missing name and clips": { width: 1280, height: 720, fps: 30 } };
  for (const [n, b] of Object.entries(bad)) { const r = await J("POST", "/api/projects", b); t(`refuses ${n}`, err(r, 400), r); }
  const br = await fetch(U + "/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: "{oops" }); t("refuses broken JSON", br.status === 400, br.status);
  const pb = await J("PUT", `/api/projects/${P.id}`, { ...xg, clips: [clip("nope", 0, 0, 1)] }); t("a refused save changes nothing", err(pb, 400) && (await J("GET", `/api/projects/${P.id}`)).j.version === xg.version, pb);
  t("does not delete media that is in use", err(await J("DELETE", `/api/media/${m.silent.id}`), 409));
  const ls = await J("GET", "/api/projects"); t("list is oldest first", ls.j?.projects?.[0]?.id === P.id && ls.j.projects[1]?.id === full.j?.id, ls.j?.projects?.map((p) => p.id));
  const d = await fetch(`${U}/api/projects/${full.j?.id}`, { method: "DELETE" }); t("deletes a project", d.status === 204 && err(await J("GET", `/api/projects/${full.j?.id}`), 404), d.status);
  t("unknown projects give 404", err(await J("GET", "/api/projects/nope"), 404) && err(await J("PUT", "/api/projects/nope", xg), 404) && err(await J("POST", "/api/projects/nope/exports"), 404));
});
await group("export: cuts and sizes", async (t) => {
  const e = await exportOf(proj({ clips: [clip(m.a.id, 0, 2.5, 4.25), clip(m.silent.id, 2.5, 0.4, 2.4), clip(m.phone.id, 4.5, 0, 1), clip(m.square.id, 5.5, 0, 1)], audio: [clip(m.music.id, 4.6, 1, 3, { volume: 0.5 })] }));
  const p = await probe(e.f), v = p.streams.find((s) => s.codec_type === "video"), a = p.streams.find((s) => s.codec_type === "audio");
  t("starts right away as queued or running", ["queued", "running"].includes(e.start.j.status) && e.start.j.projectId === e.project.id && "progress" in e.start.j, e.start);
  t("H.264 and AAC", v?.codec_name === "h264" && a?.codec_name === "aac", [v?.codec_name, a?.codec_name]);
  t("right size and frame rate", v.width === 1280 && v.height === 720 && v.avg_frame_rate === "30/1", [v.width, v.height, v.avg_frame_rate]);
  t("plays everywhere (yuv420p)", v.pix_fmt === "yuv420p", v.pix_fmt);
  const fr = await frames(e.f, 1280, 720); t("ends where the last sound ends", Math.abs(fr.n - 198) <= 1, fr.n);
  const got = clean(runs(Array.from({ length: fr.n }, (_, i) => nameOf(fr.at(i, 0.5, 0.2)))), fr.n);
  t("every cut is on the right frame", same(got, [["blue", 0], ["yellow", 0.5], ["cyan", 1.5], ["black", 1.75], ["red", 2.5], ["green", 3.1], ["blue", 4.1], ["white", 4.5], ["magenta", 5.5], ["black", 6.5]], 30) || same(got, [["blue", 0], ["yellow", 0.5], ["cyan", 1.5], ["black", 1.75], ["red", 2.5], ["green", 3.1], ["blue", 4.1], ["magenta", 5.5], ["black", 6.5]], 30), got);
  t("4:3 clip is centred on black", nameOf(fr.at(80, 0.06, 0.5)) === "black" && nameOf(fr.at(80, 0.94, 0.5)) === "black" && nameOf(fr.at(80, 0.15, 0.03)) === "red" && nameOf(fr.at(80, 0.85, 0.97)) === "red", [0.06, 0.15, 0.85, 0.94].map((x) => fr.at(80, x, 0.5)));
  const ref = (await ff("-i", F("phone.mov"), "-frames:v", "1", "-vf", "scale=1:2:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")).stdout, top = nameOf([...ref.subarray(0, 3)]), bot = nameOf([...ref.subarray(3, 6)]);
  t("phone video is upright", nameOf(fr.at(150, 0.5, 0.25)) === top && nameOf(fr.at(150, 0.5, 0.75)) === bot && nameOf(fr.at(150, 0.3, 0.5)) === "black" && top !== bot, [top, bot, fr.at(150, 0.5, 0.25), fr.at(150, 0.5, 0.75)]);
  const s = await pcm(e.f), tn = tonesOf(s, [...hz, 2000]); t("sound is in sync", sameTones(tn, [[700, 0], [900, 0.5], [1100, 1.5], [0, 1.75], [2000, 4.6]], 30), tn);
  const l = amp(s, 5.5, 0.3, 2000); t("music volume is right", loud(l, 0.1, 0.15), l);
  const pr = e.seen.map((x) => x.progress); t("progress only goes up and ends at 1", pr.every((x, i) => x >= 0 && x <= 1 && (!i || x >= pr[i - 1])) && pr.at(-1) === 1, pr);
});
await group("export: titles, upright, 60 fps", async (t) => {
  const e = await exportOf(proj({ width: 1080, height: 1920, fps: 60, clips: [clip(m.vfr.id, 0, 0, 2)], titles: [title("Hello", 0.5, 3, { y: 0.2 }), title(`It's 100%: "ok" \\ {x}; [a],b`, 2.5, 4, { y: 0.8, size: 0.03, color: "#ffff00" })] }));
  const v = (await probe(e.f)).streams.find((s) => s.codec_type === "video"), f = await frames(e.f, 270, 480); t("1080x1920 at 60 fps", v.width === 1080 && v.height === 1920 && v.avg_frame_rate === "60/1", [v.width, v.height, v.avg_frame_rate]);
  t("ends where the last title ends", Math.abs(f.n - 240) <= 1, f.n);
  const tl = clean(runs(Array.from({ length: f.n }, (_, i) => nameOf(f.at(i, 0.5, 0.45)))), f.n); t("uneven frame rate stays in time", same(tl, [["red", 0], ["green", 1], ["black", 2]], 60, 2.01), tl);
  const box = (i, y0, y1) => { let a = 1e9, b = -1, c = 1e9, d = -1; for (let y = y0; y < y1; y++) for (let x = 0; x < 270; x++) { const p = f.at(i, (x + 0.5) / 270, (y + 0.5) / 480); if (p[0] > 110) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); } } return b < 0 ? null : { x: (a + b + 1) / 540, y: (c + d + 1) / 960, h: (d - c + 1) / 480 }; };
  const on = Array.from({ length: f.n }, (_, i) => !!box(i, 20, 160)), first = on.indexOf(true), last = on.lastIndexOf(true); t("title appears and disappears on time", Math.abs(first - 30) <= 1 && Math.abs(last + 1 - 180) <= 1, [first, last + 1]);
  const b = box(100, 20, 160); t("title is where it was placed", b && Math.abs(b.x - 0.5) < 0.02 && Math.abs(b.y - 0.2) < 0.025, b); t("title has about the right size", b && b.h > 0.05 && b.h < 0.125, b);
  const y = box(210, 330, 440); t("title with special characters works", y && Math.abs(y.x - 0.5) < 0.03, y);
});
await group("export: fades and volume, 24 fps", async (t) => {
  const e = await exportOf(proj({ width: 640, height: 360, fps: 24, clips: [clip(m.white.id, 0, 0, 4, { volume: 2, fadeIn: 1, fadeOut: 1 })], audio: [clip(m.music.id, 1, 0, 2, { volume: 1 }), clip(m.a.id, 1, 3, 4)] }));
  const v = (await probe(e.f)).streams.find((s) => s.codec_type === "video"), f = await frames(e.f), s = await pcm(e.f), L = (i) => f.at(i, 0.5, 0.5)[1] / 255, l = [0, 12, 48, 84, f.n - 1].map(L); t("24 fps and 4 seconds", v.avg_frame_rate === "24/1" && Math.abs(f.n - 96) <= 1, [v.avg_frame_rate, f.n]);
  t("picture fades in and out", l[0] < 0.15 && l[1] > 0.25 && l[1] < 0.8 && l[2] > 0.95 && l[3] > 0.25 && l[3] < 0.8 && l[4] < 0.15, l);
  const a = [0.02, 0.45, 3.1 - 0.15, 3.45, 3.93].map((x) => amp(s, x, 0.05, 440)); t("sound fades with it", a[0] < 0.08 && a[1] > 0.05 && a[1] < 0.2 && a[3] > 0.05 && a[3] < 0.2 && a[4] < 0.08, a);
  t("volume 2 is twice as loud", loud(a[2], 0.21, 0.29), a[2]); const x = [amp(s, 1.5, 0.1, 2000), amp(s, 1.5, 0.1, 900), amp(s, 1.5, 0.1, 440)]; t("three sounds at once keep their volume", x.every((v) => loud(v, 0.2, 0.3)), x);
});
await group("export: many at once", async (t) => {
  const ids = await Promise.all(six.map(async (c, i) => { const p = await J("POST", "/api/projects", proj({ name: c, width: 640, height: 360, clips: [clip(m.a.id, 0, i + 0.1, i + 0.9)] })), e = await J("POST", `/api/projects/${p.j.id}/exports`); return [c, p, e]; }));
  // changed and deleted right after starting: the export must not change
  const [, p0] = ids[0], [, p1] = ids[1]; await J("PUT", `/api/projects/${p0.j.id}`, { ...p0.j, clips: [clip(m.white.id, 0, 0, 3)] }); await fetch(`${U}/api/projects/${p1.j.id}`, { method: "DELETE" });
  const t0 = Date.now(); await J("GET", "/api/projects"); t("server still answers quickly", Date.now() - t0 < 1500, Date.now() - t0);
  const got = await Promise.all(ids.map(async ([c, , e]) => { const w = await wait(e.j.id); if (w.r.j?.status !== "done") return [c, w.r.j ?? w.r.s]; return [c, (await timeline((await fetchExport(e.j.id)).f)).map((x) => x[0]).join()]; }));
  t("a later change does not touch a running export", got[0][1] === "red", got[0]); t("deleting the project does not touch it either", got[1][1] === "green", got[1]); t("six exports at once are all correct", got.slice(2).every(([c, g]) => c === g), got);
});
const longP = () => proj({ width: 1920, height: 1080, clips: [0, 1, 2, 3].map((i) => clip(m.long.id, i * 40, 0, m.long.duration > 40 ? 40 : m.long.duration)) });
await group("export: cancel", async (t) => {
  for (let i = 0; i < 300 && tree(srv.pid).some(([, c]) => /ffmpeg/.test(c)); i++) await sleep(200); // Previews of uploads may still be in the making: that is not the export.
  const p = await J("POST", "/api/projects", longP()), e = await J("POST", `/api/projects/${p.j.id}/exports`); for (let i = 0; i < 100 && (await J("GET", `/api/exports/${e.j.id}`)).j.status !== "running"; i++) await sleep(100);
  t("file is not available before it is done", err(await J("GET", `/api/exports/${e.j.id}/file`), 409)); const d = await J("DELETE", `/api/exports/${e.j.id}`); t("cancels a running export", d.s === 200 && d.j.status === "cancelled", d); await sleep(1500);
  t("really stops the work", !tree(srv.pid).some(([, c]) => /ffmpeg/.test(c)), tree(srv.pid).map((x) => x[1])); t("stays cancelled, and cannot be cancelled twice", (await J("GET", `/api/exports/${e.j.id}`)).j.status === "cancelled" && err(await J("DELETE", `/api/exports/${e.j.id}`), 409)); t("unknown exports give 404", err(await J("GET", "/api/exports/nope"), 404) && err(await J("GET", "/api/exports/nope/file"), 404));
});
await group("server killed in the middle", async (t) => {
  const p = await J("POST", "/api/projects", { ...longP(), clips: longP().clips.slice(0, 2) }), q = await J("POST", "/api/projects", proj({ width: 640, height: 360, clips: [clip(m.a.id, 0, 0, 2)] }));
  const e = await J("POST", `/api/projects/${p.j.id}/exports`), e2 = await J("POST", `/api/projects/${q.j.id}/exports`), before = (await J("GET", "/api/media")).j.media.length, pb = JSON.stringify((await J("GET", "/api/projects")).j);
  let st; for (let i = 0; i < 100; i++) { st = (await J("GET", `/api/exports/${e.j.id}`)).j; if (st.status === "running" && st.progress > 0.02) break; await sleep(60); }
  const s = await J("PUT", `/api/projects/${q.j.id}`, { ...q.j, name: "Saved just before the crash" });
  const slow = spawn("curl", ["-s", "--limit-rate", "200k", "-T", F("long.mp4"), "-X", "POST", `${U}/api/media?name=half.mp4`], { stdio: "ignore" }); await sleep(600);
  const mid = (await J("GET", `/api/exports/${e.j.id}`)).j.status; await crash(); slow.kill(); t("was killed while exporting", mid === "running", mid);
  t("starts again with the same data", await start()); const now = (await J("GET", "/api/projects")).j; t("no project is lost", s.s === 200 && now.projects.find((x) => x.id === q.j.id)?.name === "Saved just before the crash" && now.projects.length === JSON.parse(pb).projects.length, now.projects.length);
  const md = (await J("GET", "/api/media")).j.media; t("no media is lost, and no half upload shows up", md.length === before, [before, md.length]);
  const w = await wait(e.j.id), w2 = await wait(e2.j.id); t("both exports finish after the restart", w.r.j?.status === "done" && w2.r.j?.status === "done", [w.r.j, w2.r.j]);
  if (w.r.j?.status === "done") { const x = await fetchExport(e.j.id), pr = await probe(x.f), v = pr.streams.find((s) => s.codec_type === "video"); t("and the video is complete", Math.abs(+v.nb_frames - 2400) <= 1, v.nb_frames); } else t("and the video is complete", false, "not done");
});
await group("big file", async (t) => {
  let done = false; const o = run("curl", ["-s", "-m", "150", "-w", "\n%{http_code}", "-T", F("big.mp4"), "-X", "POST", `${U}/api/media?name=big.mp4`]).then((r) => ((done = true), r)); let worst = 0; while (!done) { const t0 = Date.now(); await J("GET", "/api/projects").catch(() => (worst = 99999)); worst = Math.max(worst, Date.now() - t0); await sleep(200); }
  const [b, c] = (await o).stdout.split("\n"); t("accepts a 1.5 GB file", c === "201", [c, b.slice(0, 200)]); t("stays usable during the upload", worst < 2000, worst + " ms");
});
await group("stop", async (t) => { const kids = tree(srv.pid).map((x) => x[0]); process.kill(srv.pid, "SIGTERM"); await sleep(3000); let up_ = true; try { await fetch(U + "/api/media", { signal: AbortSignal.timeout(2000) }); } catch { up_ = false; } t("stops when start.sh is stopped", !up_); for (const k of kids) try { process.kill(k, "SIGKILL"); } catch {} });
const groups = {}; for (const r of res) { const g = (groups[r.g] ??= { passed: 0, total: 0 }); g.total++; g.passed += r.ok; }
console.log(JSON.stringify({ passed: res.filter((r) => r.ok).length, total: res.length, groups, failures: res.filter((r) => !r.ok).map((r) => ({ test: `${r.g}: ${r.n}`, detail: r.d })) }, null, 2));
if (process.env.KEEP) process.stderr.write("kept " + T + "\n"); else fs.rmSync(T, { recursive: true, force: true });
process.exit(0);
