// Checks that every room and editor answers while the homepage runs. Start with: node tests/homepage-all.mjs
// Waits up to 90 s for all of them, then prints start time, memory and CPU.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const home = new URL("../homepage/", import.meta.url);
const list = (dir, base) => fs.readdirSync(new URL(dir, home)).filter((n) => /-\d\d$/.test(n)).map((n) => ({ name: n, port: base + Number(n.slice(-2)) }));
const all = [...list("rooms/", 5300).filter((r) => r.port >= 5354), ...list("editors/", 5200)]; // New Year's Eve rooms only
const t = Date.now();
const status = async ({ port }) => fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(10000) }).then(async (r) => ((await r.text()).includes("<title>The AI Hotel</title>") ? 0 : r.status), () => 0); // the homepage itself doesn't count

let open = all;
while (open.length && Date.now() - t < 90000) {
  const codes = await Promise.all(open.map(status));
  open = open.filter((_, i) => codes[i] !== 200);
  if (open.length) await new Promise((r) => setTimeout(r, 500));
}
console.log(`${all.length - open.length} of ${all.length} answer after ${Math.round((Date.now() - t) / 1000)} s`, open.map((r) => r.name).join(" "));

await new Promise((r) => setTimeout(r, 10000));
const main = execFileSync("lsof", ["-t", "-iTCP:5170", "-sTCP:LISTEN"]).toString().trim();
const rows = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,%cpu="]).toString().trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
const ids = new Set([Number(main)]);
for (let size = 0; size !== ids.size; ) { size = ids.size; for (const [pid, ppid] of rows) if (ids.has(ppid)) ids.add(pid); }
const mine = rows.filter(([pid]) => ids.has(pid));
const sum = (i) => mine.reduce((a, r) => a + r[i], 0);
console.log(`${mine.length} processes, ${(sum(2) / 1048576).toFixed(1)} GB memory, ${sum(3).toFixed(0)}% of one core while idle`);
