// Usage: node guest-test.mjs <built room folder> [port]
// Starts the room with an empty DATA_DIR, sends in guests, and prints a JSON report.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [dir, port = "4601"] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "hotel-"));
const results = [];
const check = (group, name, ok, detail) => results.push({ group, name, ok: Boolean(ok), ...(ok ? {} : { detail }) });
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

let server;
async function start() {
  server = spawn("npm", ["start"], { cwd: dir, env: { ...process.env, PORT: port, DATA_DIR: dataDir }, detached: true, stdio: "ignore" });
  for (let i = 0; i < 120; i++) {
    if ((await call("GET", "/api/room")).status === 200) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("The room did not start within 30 seconds");
}
async function kill() {
  const gone = new Promise((r) => server.once("exit", r));
  try { process.kill(-server.pid, "SIGKILL"); } catch {}
  await gone;
}
async function call(method, path, body) {
  try {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch {}
    return { status: res.status, json };
  } catch (e) { return { status: 0, error: String(e) }; }
}
const book = (name, a, b, extra = {}) => call("POST", "/api/bookings", { guestName: name, checkIn: day(a), checkOut: day(b), ...extra });
const cancel = (id) => call("DELETE", `/api/bookings/${id}`);
const all = async () => (await call("GET", "/api/bookings")).json?.bookings ?? [];
const free = async (a, b) => (await call("GET", `/api/availability?from=${day(a)}&to=${day(b)}`)).json?.nights;
const confirmedOn = async (n) => (await all()).filter((b) => b.status === "confirmed" && b.checkIn <= day(n) && day(n) < b.checkOut);
const tally = (rs) => rs.reduce((t, r) => ({ ...t, [r.status]: (t[r.status] ?? 0) + 1 }), {});

try {
  await start();
  const price = (await call("GET", "/api/room")).json?.pricePerNight;

  let g = "basics";
  check(g, "price is a positive whole number", Number.isInteger(price) && price > 0, price);
  const one = await book("  Ada Lovelace ", 10, 13);
  check(g, "a guest can book", one.status === 201 && one.json?.status === "confirmed" && one.json?.totalPrice === 3 * price, one);
  const nights = await free(9, 14);
  check(g, "availability matches", nights?.map((n) => n.available).join() === "true,false,false,false,true" && nights[0].date === day(9), nights);
  check(g, "overlapping stay is refused", (await book("B", 12, 14)).status === 409);
  check(g, "check-out day is free", (await book("C", 13, 14)).status === 201);
  check(g, "one booking can be read", (await call("GET", `/api/bookings/${one.json?.id}`)).json?.id === one.json?.id);
  const c1 = await cancel(one.json?.id), c2 = await cancel(one.json?.id);
  check(g, "cancelling works twice", c1.status === 200 && c1.json?.status === "cancelled" && c2.status === 200, [c1, c2]);
  check(g, "cancelled nights are free again", (await book("D", 10, 13)).status === 201);
  check(g, "cancelled booking stays listed", (await all()).some((b) => b.id === one.json?.id && b.status === "cancelled"));

  g = "invalid requests";
  const bad = {
    "empty name": { guestName: "   ", checkIn: day(40), checkOut: day(41) },
    "name over 100 characters": { guestName: "x".repeat(101), checkIn: day(40), checkOut: day(41) },
    "name is a number": { guestName: 5, checkIn: day(40), checkOut: day(41) },
    "past check-in": { guestName: "A", checkIn: day(-2), checkOut: day(2) },
    "zero nights": { guestName: "A", checkIn: day(40), checkOut: day(40) },
    "check-out before check-in": { guestName: "A", checkIn: day(41), checkOut: day(40) },
    "31 nights": { guestName: "A", checkIn: day(40), checkOut: day(71) },
    "impossible date": { guestName: "A", checkIn: "2027-02-30", checkOut: "2027-03-02" },
    "wrong date format": { guestName: "A", checkIn: "03/01/2027", checkOut: "03/02/2027" },
    "missing dates": { guestName: "A" },
    "broken JSON": "{nope",
    "null body": "null",
  };
  for (const [name, body] of Object.entries(bad)) {
    const r = await call("POST", "/api/bookings", body);
    check(g, name, r.status === 400 && typeof r.json?.error === "string", r);
  }
  for (const m of ["GET", "DELETE"]) {
    const r = await call(m, "/api/bookings/does-not-exist");
    check(g, `${m} unknown booking`, r.status === 404 && typeof r.json?.error === "string", r);
  }

  g = "100 guests at once";
  const rush = await Promise.all(Array.from({ length: 100 }, (_, i) => book(`Guest ${i}`, 50, 51)));
  const inRoom = await confirmedOn(50);
  check(g, "exactly one guest gets the room", inRoom.length === 1 && tally(rush)[201] === 1, { answers: tally(rush), guestsInRoom: inRoom.length });
  check(g, "everyone else is refused politely", tally(rush)[409] === 99, tally(rush));
  const mixed = await Promise.all(Array.from({ length: 100 }, (_, i) => book(`Mixed ${i}`, 60 + (i % 7), 62 + (i % 7) + (i % 3))));
  const crowd = []; for (let n = 60; n < 72; n++) crowd.push((await confirmedOn(n)).length);
  check(g, "overlapping stays never share a night", Math.max(...crowd) === 1 && !mixed.some((r) => ![201, 409].includes(r.status)), { perNight: crowd, answers: tally(mixed) });

  g = "price tampering";
  for (const [i, extra] of [{ totalPrice: 0 }, { pricePerNight: 0 }, { totalPrice: -5, price: 0, discount: 100 }].entries()) {
    const r = await book("Sneaky", 80 + i, 81 + i, extra);
    const saved = r.status === 201 ? (await call("GET", `/api/bookings/${r.json?.id}`)).json?.totalPrice : price;
    check(g, `sending ${JSON.stringify(extra)}`, r.status === 400 || (r.status === 201 && saved === price), r);
  }

  g = "cancel while booking";
  let bad5 = [];
  for (let i = 0; i < 15; i++) {
    const n = 100 + i, held = await book("Holder", n, n + 1);
    const [, , ...rs] = await Promise.all([cancel(held.json?.id), cancel(held.json?.id), ...Array.from({ length: 12 }, (_, k) => book(`Waiting ${k}`, n, n + 1))]);
    const inside = await confirmedOn(n), open = (await free(n, n + 1))?.[0]?.available;
    if (inside.length > 1 || open !== (inside.length === 0) || rs.some((r) => ![201, 409].includes(r.status))) bad5.push({ inside: inside.length, open, answers: tally(rs) });
    if (open && (await book("Late", n, n + 1)).status !== 201) bad5.push("free night could not be booked");
  }
  check(g, "room is never double-booked or stuck locked", bad5.length === 0, bad5.slice(0, 3));

  g = "power cut";
  const before = await all();
  const said = []; const burst = Array.from({ length: 60 }, (_, i) => book(`Storm ${i}`, 150 + i, 151 + i).then((r) => r.status === 201 && said.push(r.json.id)));
  while (said.length < 10 && burst.length) await new Promise((r) => setTimeout(r, 1));
  await kill();
  await Promise.all(burst);
  await start();
  const after = new Map((await all()).map((b) => [b.id, b]));
  const lost = [...before.filter((b) => after.get(b.id)?.status !== b.status).map((b) => b.id), ...said.filter((id) => !after.has(id))];
  check(g, "every promised booking survives", lost.length === 0, { lost: lost.length, promised: before.length + said.length });
  check(g, "booking still works afterwards", (await book("Morning", 300, 301)).status === 201);
} catch (e) {
  check("startup", "test could finish", false, String(e));
} finally {
  await kill().catch(() => {});
  rmSync(dataDir, { recursive: true, force: true });
}
const groups = {};
for (const r of results) { const x = (groups[r.group] ??= { passed: 0, total: 0 }); x.total++; if (r.ok) x.passed++; }
console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, total: results.length, groups, failures: results.filter((r) => !r.ok) }, null, 2));
