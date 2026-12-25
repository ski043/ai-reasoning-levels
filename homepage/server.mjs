// The AI Hotel homepage. Start with: node server.mjs   Opens on http://localhost:5170
// Each room (copies in ./rooms) starts on port 51<room number> the first time its page is opened.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const HERE = import.meta.dirname, PHOTOS = path.join(HERE, "..", "results"), PORT = 5170;

const LEVELS = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra high"], ["max", "Max"], ["ultra", "Ultra"], ["persistent", "Persistent"]];
const MODELS = [["opus", "Opus 5.6"], ["sonnet", "Sonnet 5.6"], ["astra", "GPT-6.3 Astra"], ["gemini", "Gemini 4 Neon"]];
const THEMES = [["ocean", "Ocean", "/"], ["christmas", "Christmas", "/christmas"]];
// room, model, level, name, minutes, dollars at API prices, cover photo
const ROOMS = [
  ["03", "opus", "low", "The Drowned Light", 32, 6.13], ["04", "opus", "medium", "The Keeper's Light", 46, 8.38],
  ["05", "opus", "high", "Low Tide", 61, 12.24], ["06", "opus", "xhigh", "The Drowned Light", 87, 18.68],
  ["07", "opus", "max", "The Drowned Light", 276, 72.09, "5-lights-off"], ["41", "opus", "ultra", "The Lantern Room", 97, 84.69, "2-chair"],
  ["09", "sonnet", "low", "The Lantern Deep", 16, 2.23], ["10", "sonnet", "medium", "The Listening Room", 24, 3.29],
  ["11", "sonnet", "high", "The Night Porter Suite", 49, 6.0], ["12", "sonnet", "xhigh", "The Neighbour's Window", 75, 10.43],
  ["13", "sonnet", "max", "Hill View", 126, 19.64], ["14", "sonnet", "ultra", "The Neighbour's Window", 102, 31.64],
  ["15", "astra", "low", "The Drift", 6.4, 1.24], ["16", "astra", "medium", "The Manta Suite", 7.4, 1.51],
  ["17", "astra", "high", "Manta Suite", 16.5, 3.54], ["18", "astra", "xhigh", "The Manta Suite", 24.5, 5.45],
  ["19", "astra", "max", "Whalesong Suite", 30.3, 7.99], ["20", "astra", "ultra", "The Manta Suite", 25.4, 11.44],
  ["21", "astra", "persistent", "Aurelia Suite", 81.5, 23.26],
  ["42", "gemini", "low", "The Abyssal Observatory", 8.6, 1.12], ["43", "gemini", "medium", "The Bathysphere Suite", 16.5, 2.18],
  ["44", "gemini", "high", "The Bathysphere Conservatory", 24.8, 3.19], ["45", "gemini", "xhigh", "The Bathysphere Observatory", 28.5, 4.17],
  // Christmas
  ["22", "opus", "low", "The Snow Globe", 76, 8.04], ["23", "opus", "medium", "The Snow Globe Room", 71, 8.78],
  ["24", "opus", "high", "The Snow Globe Suite", 51, 12.07], ["25", "opus", "xhigh", "The Bauble", 80, 18.34],
  ["50", "opus", "max", "The Deep Midwinter", 199.8, 49.76, "0-overview"], ["51", "opus", "ultra", "The Lost Property Suite", 225.1, 127.07],
  ["28", "sonnet", "low", "The Snow Globe Suite", 18, 2.04], ["29", "sonnet", "medium", "The Snow Globe Suite", 20, 2.81],
  ["30", "sonnet", "high", "The Snow Globe Room", 50, 5.99], ["31", "sonnet", "xhigh", "The Bauble Suite", 92, 10.21],
  ["52", "sonnet", "max", "The Snow Globe Suite", 111.4, 18.57], ["53", "sonnet", "ultra", "The Snow Globe Suite", 248.6, 66.13],
  ["34", "astra", "low", "The Midnight Express", 6, 1.19], ["35", "astra", "medium", "The Evergreen", 10, 2.15],
  ["36", "astra", "high", "Aurora Suite", 18.2, 3.63], ["37", "astra", "xhigh", "The North Star", 27.2, 7.35],
  ["38", "astra", "max", "Northstar Express", 30.4, 6.95], ["39", "astra", "ultra", "The Snowglobe Suite", 22.7, 10.61],
  ["40", "astra", "persistent", "The Northstar", 79.2, 23.37],
  ["46", "gemini", "low", "The Starlight Chalet", 6.3, 1.09], ["47", "gemini", "medium", "The St. Nicholas Observatory", 13.4, 1.74],
  ["48", "gemini", "high", "The Snowglobe Conservatory", 20.4, 2.92], ["49", "gemini", "xhigh", "The Clockmaker's Alpine Observatory", 25.2, 4.01],
].map(([id, model, level, name, min, usd, cover = "1-enter"], i) => {
  const t = JSON.parse(fs.readFileSync(path.join(PHOTOS, `room-${id}.json`), "utf8"));
  const photos = fs.readdirSync(path.join(PHOTOS, `room-${id}`)).filter((f) => f.endsWith(".png")).sort();
  return { id, theme: i < 23 ? "ocean" : "christmas", model, level, name, min, usd, cover, photos, passed: t.passed, total: t.total };
});

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const label = (list, key) => list.find(([k]) => k === key)[1];
const levelName = (r) => (r.level === "ultra" && r.model !== "astra" ? "Ultracode" : label(LEVELS, r.level));
const money = (n) => `$${n.toFixed(2)}`;
const time = (m) => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim(); };
const find = (theme, model, level) => ROOMS.find((r) => r.theme === theme && r.model === model && r.level === level);

const page = (title, css, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>
:root{color-scheme:dark;--bg:#111214;--line:#2b2d31;--dim:#a0a3a9;--text:#f4f4f2;--hit:#ffd60a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.4 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:inherit;text-decoration:none}:focus-visible{outline:3px solid var(--hit);outline-offset:3px}h1,h2,h3,p{margin:0}
nav{display:flex;gap:2px}nav a{font-weight:600;color:var(--dim);border-radius:6px;padding:6px 10px;white-space:nowrap}
nav a:hover{color:var(--text);background:#222428}nav a[aria-current]{background:var(--hit);color:#111}
${css}</style>${body}</html>`;

const home = (theme) => page("The AI Hotel", `
main{max-width:1680px;margin:auto;padding:40px 32px 80px}
h1{font-size:clamp(40px,5vw,76px);font-weight:900;letter-spacing:-.04em;line-height:1}
.intro{color:var(--dim);font-size:18px;max-width:62ch;margin:14px 0 20px}main>nav{margin-bottom:24px;font-size:17px}
.grid{display:grid;grid-template-columns:120px repeat(${MODELS.length},minmax(200px,1fr));gap:28px 20px}
.head{position:sticky;top:0;z-index:1;background:var(--bg);padding:14px 0;border-bottom:1px solid var(--line)}
.head h2{font-size:24px;font-weight:900;letter-spacing:-.02em}.head p{color:var(--dim)}
.level{font-size:20px;font-weight:800;letter-spacing:-.01em;line-height:1.15}
.card{display:block;border-radius:8px}.card img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;background:#1b1c1f}
.card:hover img{outline:3px solid var(--hit)}
.row{display:flex;justify-content:space-between;gap:12px;margin-top:10px;font-weight:700;font-size:17px}.meta{color:var(--dim)}
`, `<main><h1>The AI Hotel</h1>
<p class="intro">Every model built one ${theme === "ocean" ? "underwater" : "Christmas"} hotel room and its booking system from the same prompt, once per reasoning level. Click a room to walk around in it.</p>
<nav aria-label="Theme">${THEMES.map(([k, n, href]) => `<a href="${href}"${k === theme ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</nav>
<div class="grid"><div class="head"></div>${MODELS.map(([m, n]) => {
  const rs = ROOMS.filter((r) => r.theme === theme && r.model === m);
  return `<div class="head"><h2>${n}</h2><p>${rs.length} rooms, ${money(rs.reduce((a, r) => a + r.usd, 0))} in total</p></div>`;
}).join("")}
${LEVELS.map(([l, n]) => `<h3 class="level">${n}</h3>` + MODELS.map(([m, mn]) => {
  const r = find(theme, m, l);
  return r ? `<a class="card" href="/room/${r.id}"><img src="/photo/${r.id}/${r.cover}.png" alt="${mn}, ${levelName(r)}: ${esc(r.name)}"><div class="row"><span>${esc(r.name)}</span><span>${money(r.usd)}</span></div><p class="meta">${levelName(r)}, ${time(r.min)}, ${r.passed}/${r.total} booking checks</p></a>` : "<div></div>";
}).join("")).join("")}</div></main>`);

const room = (r) => {
  const model = label(MODELS, r.model);
  return page(`${model} ${levelName(r)}`, `
body{height:100dvh;display:flex;flex-direction:column;overflow:hidden}
header{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;padding:10px 16px;border-bottom:1px solid var(--line)}
button,.btn{font:inherit;font-weight:600;color:var(--dim);background:none;border:0;border-radius:6px;padding:6px 10px;cursor:pointer;white-space:nowrap}
button:hover,.btn:hover{color:var(--text);background:#222428}
.info{margin-left:auto;white-space:nowrap}.info b{font-weight:800}.info span{color:var(--dim)}
@media(max-width:1919px){.info span{display:none}}@media(max-width:1640px){.info{display:none}#toggle{margin-left:auto}header{column-gap:8px}header a,header button{padding-inline:8px}}
iframe{flex:1;width:100%;border:0;background:#000}
#photos{flex:1;overflow:auto;padding:20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:12px;align-content:start}
#photos img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:6px}[hidden]{display:none!important}
`, `<header><a class="btn" href="${THEMES.find(([k]) => k === r.theme)[2]}">← All rooms</a>
<nav aria-label="Theme">${THEMES.map(([k, n]) => `<a href="/room/${find(k, r.model, r.level).id}"${k === r.theme ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</nav>
<nav aria-label="Model">${MODELS.map(([m, n]) => { const t = find(r.theme, m, r.level) ?? ROOMS.findLast((x) => x.theme === r.theme && x.model === m); return `<a href="/room/${t.id}"${m === r.model ? ' aria-current="page"' : ""}>${n}</a>`; }).join("")}</nav>
<nav aria-label="Reasoning level">${ROOMS.filter((x) => x.theme === r.theme && x.model === r.model).map((x) => `<a href="/room/${x.id}"${x === r ? ' aria-current="page"' : ""}>${levelName(x)}</a>`).join("")}</nav>
<p class="info"><b>${esc(r.name)}</b> <span>${money(r.usd)}, ${time(r.min)}, ${r.passed}/${r.total} checks</span></p>
<button id="toggle" style="min-width:76px">Photos</button><a class="btn" id="alone" target="_blank">Room only ↗</a></header>
<iframe title="${esc(r.name)}" allow="autoplay; fullscreen"></iframe>
<div id="photos" hidden>${r.photos.map((f) => `<a href="/photo/${r.id}/${f}" target="_blank"><img loading="lazy" src="/photo/${r.id}/${f}" alt="${f.slice(0, -4)}"></a>`).join("")}</div>
<script>
const url="http://"+location.hostname+":51${r.id}/",f=document.querySelector("iframe"),p=document.querySelector("#photos"),t=document.querySelector("#toggle");
document.querySelector("#alone").href=url;f.onload=()=>f.focus();
(async()=>{for(let i=0;i<60;i++){try{await fetch(url,{mode:"no-cors"});break}catch{await new Promise(r=>setTimeout(r,500))}}f.src=url})();
t.onclick=()=>{p.hidden=!p.hidden;f.hidden=!p.hidden;t.textContent=p.hidden?"Photos":"Room"};
</script>`);
};

const running = new Map();
const start = (id) => {
  if (running.has(id)) return;
  const data = path.join(HERE, "data", id), log = fs.openSync(path.join(HERE, "logs", `${id}.log`), "w");
  fs.mkdirSync(data, { recursive: true });
  running.set(id, spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", `51${id}`], {
    cwd: path.join(HERE, "rooms", `room-${id}`), stdio: ["ignore", log, log],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DATA_DIR: data },
  }).on("exit", (code) => { running.delete(id); console.log(`Room ${id} stopped (${code}), see logs/${id}.log`); }));
  fs.closeSync(log);
};
const stop = () => { for (const c of running.values()) c.kill(); process.exit(); };
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, stop);

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  const html = (s) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(s);
  const theme = THEMES.find(([, , href]) => href === url);
  if (theme) return html(home(theme[0]));
  const r = ROOMS.find((x) => x.id === url.match(/^\/(?:room|photo)\/(\d\d)(?:\/|$)/)?.[1]);
  if (r && url === `/room/${r.id}`) { start(r.id); return html(room(r)); }
  const photo = r?.photos.find((f) => url === `/photo/${r.id}/${f}`);
  if (!photo) return res.writeHead(404).end("Not found");
  res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=3600" });
  fs.createReadStream(path.join(PHOTOS, `room-${r.id}`, photo)).pipe(res);
}).listen(PORT, "127.0.0.1", () => {
  console.log(`The AI Hotel is open: http://localhost:${PORT}\nClose this window to stop it.`);
});
