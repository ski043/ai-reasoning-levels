// Bundles one TypeScript entry with esbuild, serves it next to public/, opens it in
// headless Chrome with the real GPU and takes screenshots. Dev tool only.
//
//   node tools/harness.mjs --entry tools/harness/foo.ts --out /tmp/foo.png \
//        [--size 1280x720] [--shots '[{"eval":"window.setView(1)","wait":300,"out":"/tmp/a.png"}]'] [--url http://...]
//
// The page should set window.__ready = true when the first frame is worth looking at.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import * as esbuild from "esbuild";

const args = Object.fromEntries(
  process.argv.slice(2).join("\u0001").split("\u0001--").map((s) => {
    const [k, ...v] = s.replace(/^--/, "").split("\u0001");
    return [k, v.join(" ")];
  }),
);
const root = path.resolve(import.meta.dirname, "..");
const [w, h] = (args.size || "1280x720").split("x").map(Number);
const types = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".glb": "model/gltf-binary", ".wasm": "application/wasm", ".css": "text/css" };

let server, url = args.url;
if (args.entry) {
  const out = await esbuild.build({ entryPoints: [path.resolve(root, args.entry)], bundle: true, write: false, format: "esm", target: "es2022", sourcemap: "inline", alias: { "@": root }, define: { "process.env.NODE_ENV": '"development"' }, loader: { ".glsl": "text" } });
  const js = out.outputFiles[0].text;
  const html = `<!doctype html><meta charset=utf-8><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><body><script type=module src=/__entry.js></script>`;
  server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p === "/") return res.writeHead(200, { "content-type": "text/html" }).end(html);
    if (p === "/__entry.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    const f = path.join(root, "public", path.normalize(p));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://127.0.0.1:${server.address().port}/`;
}
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: Number(args.dpr || 1) });
page.on("console", (m) => { const t = m.text(); if (!/GPU stall|GL Driver Message/.test(t)) console.log(`[${m.type()}]`, t.slice(0, 1500)); });
page.on("response", (r) => { if (r.status() >= 400) console.log("[http]", r.status(), r.url()); });
page.on("pageerror", (e) => console.log("[pageerror]", e.stack || e.message));
let code = 0;
try {
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: Number(args.timeout || 40000) });
  await page.waitForTimeout(Number(args.wait || 200));
  if (args.out) await page.screenshot({ path: args.out });
  for (const s of args.shots ? JSON.parse(args.shots) : []) {
    if (s.eval) { const r = await page.evaluate(s.eval); if (r !== undefined && s.log) console.log("=>", JSON.stringify(r)); }
    await page.waitForTimeout(s.wait ?? 200);
    if (s.out) await page.screenshot({ path: s.out });
  }
} catch (e) { console.log("[harness]", e.message); if (args.out) await page.screenshot({ path: args.out }).catch(() => {}); code = 1; }
await browser.close();
server?.close();
process.exit(code);
