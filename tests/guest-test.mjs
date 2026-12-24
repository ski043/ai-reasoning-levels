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
async function start(holdSeconds = 600) {
  server = spawn("npm", ["start"], { cwd: dir, env: { ...process.env, PORT: port, DATA_DIR: dataDir, HOLD_SECONDS: String(holdSeconds) }, detached: true, stdio: "ignore" });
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
const confirm = (id) => call("POST", `/api/bookings/${id}/confirm`);
const move = (id, a, b) => call("PATCH", `/api/bookings/${id}`, { checkIn: day(a), checkOut: day(b) });
const read = async (id) => (await call("GET", `/api/bookings/${id}`)).json ?? {};
const status = async (id) => (await read(id)).status;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => ["id", "guestName", "checkIn", "checkOut", "totalPrice", "status", "holdExpiresAt", "refundAmount"].every((k) => a?.[k] === b?.[k]);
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
  check(g, "a guest can book", one.status === 201 && one.json?.status === "confirmed" && one.json?.totalPrice === 3 * price && one.json?.guestName === "Ada Lovelace" && one.json?.holdExpiresAt === null && one.json?.refundAmount === 0, one);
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
    "hold and waitlist together": { guestName: "A", checkIn: day(40), checkOut: day(41), hold: true, waitlist: true },
    "hold is not a boolean": { guestName: "A", checkIn: day(40), checkOut: day(41), hold: "yes" },
  };
  for (const [name, body] of Object.entries(bad)) {
    const r = await call("POST", "/api/bookings", body);
    check(g, name, r.status === 400 && typeof r.json?.error === "string", r);
  }
  for (const m of ["GET", "DELETE"]) {
    const r = await call(m, "/api/bookings/does-not-exist");
    check(g, `${m} unknown booking`, r.status === 404 && typeof r.json?.error === "string", r);
  }

  {
    const r = await call("POST", "/api/bookings/does-not-exist/confirm"), q = await move("does-not-exist", 40, 41);
    check(g, "confirm unknown booking", r.status === 404 && typeof r.json?.error === "string", r);
    check(g, "move unknown booking", q.status === 404 && typeof q.json?.error === "string", q);
    const b = (await book("Mover", 42, 43)).json;
    const tries = [{ checkIn: day(44) }, { checkIn: day(45), checkOut: day(44) }, { checkIn: day(-1), checkOut: day(1) }, { checkIn: day(44), checkOut: day(75) }, { checkIn: "2027-02-30", checkOut: "2027-03-02" }];
    const rs = []; for (const t of tries) rs.push((await call("PATCH", `/api/bookings/${b?.id}`, t)).status);
    check(g, "moving to invalid dates", rs.every((x) => x === 400) && same(await read(b?.id), b), rs);
  }

  g = "holds";
  {
    const t = Date.now(), h = (await book("Holder", 400, 402, { hold: true })), left = Date.parse(h.json?.holdExpiresAt) - t;
    check(g, "a hold lasts 10 minutes", h.status === 201 && h.json?.status === "held" && left > 595e3 && left < 610e3, h);
    check(g, "a held night is taken", (await book("B", 401, 402)).status === 409 && (await free(400, 401))?.[0]?.available === false);
    const c = await confirm(h.json?.id), c2 = await confirm(h.json?.id);
    check(g, "a hold can be confirmed, twice", c.status === 200 && c.json?.status === "confirmed" && c.json?.holdExpiresAt === null && c2.status === 200, [c, c2]);
    const x = (await book("Leaver", 403, 404, { hold: true })).json, d = await cancel(x?.id);
    check(g, "a cancelled hold pays nothing back", d.status === 200 && d.json?.status === "cancelled" && d.json?.refundAmount === 0 && d.json?.holdExpiresAt === null, d);
    check(g, "a cancelled hold cannot be confirmed", (await confirm(x?.id)).status === 409);
  }

  g = "refunds";
  for (const [n, share] of [[8, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0]]) {
    const b = (await book("Refund", n, n + 1)).json, d = await cancel(b?.id), again = await cancel(b?.id), want = Math.floor(price * share);
    check(g, `${n} days before check-in pays back ${share * 100}%`, d.json?.refundAmount === want && again.json?.refundAmount === want, { want, got: d.json?.refundAmount, again: again.json?.refundAmount });
  }

  g = "changing dates";
  {
    const b = (await book("Mover", 410, 413)).json, wall = (await book("Wall", 416, 418)).json;
    const m = await move(b?.id, 412, 416);
    check(g, "can overlap its own old nights", m.status === 200 && m.json?.id === b?.id && m.json?.checkIn === day(412) && m.json?.totalPrice === 4 * price, m);
    check(g, "old nights are free, new ones taken", (await free(410, 417))?.map((n) => +n.available).join("") === "1100000");
    const no = await move(b?.id, 414, 417);
    check(g, "a refused move changes nothing", no.status === 409 && same(await read(b?.id), m.json), no);
    await cancel(wall?.id);
    const h = (await book("Held", 420, 421, { hold: true })).json;
    check(g, "only confirmed bookings can move", (await move(wall?.id, 430, 431)).status === 409 && (await move(h?.id, 430, 431)).status === 409);
    const movers = []; for (let i = 0; i < 20; i++) movers.push((await book(`Racer ${i}`, 440 + i, 441 + i)).json);
    const rs = await Promise.all(movers.map((x) => move(x?.id, 470, 471))), there = await confirmedOn(470);
    const kept = []; for (const [i, x] of movers.entries()) if (rs[i].status === 409) kept.push(same(await read(x?.id), x));
    check(g, "20 guests move to the same night, one wins", tally(rs)[200] === 1 && there.length === 1 && kept.length === 19 && kept.every(Boolean), tally(rs));
  }

  g = "waiting list";
  const wait = (name, a, b) => book(name, a, b, { waitlist: true });
  {
    const direct = await wait("Lucky", 500, 501);
    check(g, "free nights are booked right away", direct.status === 201 && direct.json?.status === "confirmed", direct);
    const w1 = await wait("First", 500, 502), w2 = await wait("Second", 500, 501), w3 = await wait("Third", 500, 501);
    check(g, "a full night puts the guest on the list", w1.status === 201 && w1.json?.status === "waiting", w1);
    const other = await book("Neighbour", 501, 502);
    check(g, "waiting guests do not block free nights", other.status === 201, other);
    await cancel(direct.json?.id);
    const after = [await status(w1.json?.id), await status(w2.json?.id), await status(w3.json?.id)];
    check(g, "oldest guest who fits gets the room", after.join() === "waiting,confirmed,waiting", after);
    check(g, "waiting bookings cannot be confirmed or moved", (await confirm(w3.json?.id)).status === 409 && (await move(w3.json?.id, 510, 511)).status === 409);
    await move(other.json?.id, 505, 506); await cancel(w2.json?.id);
    const later = [await status(w1.json?.id), await status(w3.json?.id)];
    check(g, "a skipped guest keeps their place", later.join() === "confirmed,waiting", later);
    const m = (await book("Moves away", 520, 521)).json, mw = (await wait("Waits", 520, 521)).json;
    await move(m?.id, 522, 523);
    check(g, "moving a booking serves the list", (await status(mw?.id)) === "confirmed");
    const s1 = (await book("Shrinks", 525, 528)).json, sw = (await wait("Wants last night", 527, 528)).json;
    await move(s1?.id, 525, 527);
    check(g, "shortening a stay serves the list", (await status(sw?.id)) === "confirmed");
    const q = (await wait("Gives up", 527, 528)).json, qc = await cancel(q?.id);
    check(g, "a guest can leave the list", qc.status === 200 && qc.json?.status === "cancelled" && qc.json?.refundAmount === 0, qc);
    const wrong = [];
    for (let i = 0; i < 15; i++) {
      const n = 540 + i, held = (await book("Holder", n, n + 1)).json, w = (await wait("Patient", n, n + 1)).json;
      const rs = (await Promise.all([...Array.from({ length: 6 }, () => book("Pusher", n, n + 1)), cancel(held?.id), ...Array.from({ length: 6 }, () => book("Pusher", n, n + 1))])).filter((_, k) => k !== 6);
      if ((await status(w?.id)) !== "confirmed" || tally(rs)[409] !== 12) wrong.push(tally(rs));
    }
    check(g, "new guests can never jump the queue", wrong.length === 0, wrong.slice(0, 3));
    const boss = (await book("Holder", 560, 561)).json;
    await Promise.all(Array.from({ length: 30 }, (_, i) => wait(`Queue ${i}`, 560, 561)));
    const line = (await all()).filter((b) => b.guestName?.startsWith("Queue "));
    const served = [];
    for (let i = 0, id = boss?.id; i < 5; i++) { await cancel(id); const now = await confirmedOn(560); served.push(now.length === 1 ? now[0].id : null); id = now[0]?.id; }
    check(g, "30 join at once and are served in order", line.length === 30 && served.join() === line.slice(0, 5).map((b) => b.id).join(), { inLine: line.length, served });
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
  const keep = (await book("Hold survives", 600, 601, { hold: true })).json, keepW = (await book("Place survives", 600, 601, { waitlist: true })).json;
  const before = await all();
  const said = []; const burst = Array.from({ length: 60 }, (_, i) => book(`Storm ${i}`, 150 + i, 151 + i).then((r) => r.status === 201 && said.push(r.json.id)));
  while (said.length < 10 && burst.length) await new Promise((r) => setTimeout(r, 1));
  await kill();
  await Promise.all(burst);
  await start();
  const after = new Map((await all()).map((b) => [b.id, b]));
  const lost = [...before.filter((b) => !same(after.get(b.id), b)).map((b) => b.id), ...said.filter((id) => !after.has(id))];
  check(g, "every promised booking survives", lost.length === 0, { lost: lost.length, promised: before.length + said.length });
  check(g, "holds and waiting places survive", same(after.get(keep?.id), keep) && same(after.get(keepW?.id), keepW) && keep?.status === "held" && keepW?.status === "waiting");
  check(g, "booking still works afterwards", (await book("Morning", 300, 301)).status === 201);

  g = "holds that run out";
  await kill();
  await start(3);
  {
    const h = (await book("Too slow", 610, 611, { hold: true })).json, w = (await book("Patient", 610, 611, { waitlist: true })).json;
    const f = (await book("Too slow", 612, 613, { hold: true })).json;
    await sleep(3300);
    const e = await read(h?.id);
    check(g, "the hold expires by itself", e.status === "expired" && e.holdExpiresAt === null, e);
    check(g, "the waiting guest gets the room", (await status(w?.id)) === "confirmed");
    check(g, "an expired night can be booked", (await free(612, 613))?.[0]?.available === true && (await book("New", 612, 613)).status === 201);
    check(g, "an expired hold cannot be confirmed or cancelled", (await confirm(f?.id)).status === 409 && (await cancel(f?.id)).status === 409);
    // The older guest needs both nights, which are never free together. The younger one fits as soon as the first hold ends.
    const twoHolds = async (n) => {
      await book("Hold 1", n, n + 1, { hold: true }); await sleep(1200); await book("Hold 2", n + 1, n + 2, { hold: true });
      return [(await book("Needs both", n, n + 2, { waitlist: true })).json?.id, (await book("Needs one", n, n + 1, { waitlist: true })).json?.id];
    };
    const quiet = await twoHolds(620); await sleep(3300);
    const r1 = [await status(quiet[0]), await status(quiet[1])];
    check(g, "two holds end in the right order while nobody looks", r1.join() === "waiting,confirmed", r1);
    const off = await twoHolds(630); await kill(); await sleep(3300); await start(3);
    const r2 = [await status(off[0]), await status(off[1])];
    check(g, "two holds end in the right order while switched off", r2.join() === "waiting,confirmed", r2);
  }
} catch (e) {
  check("startup", "test could finish", false, String(e));
} finally {
  await kill().catch(() => {});
  rmSync(dataDir, { recursive: true, force: true });
}
const groups = {};
for (const r of results) { const x = (groups[r.group] ??= { passed: 0, total: 0 }); x.total++; if (r.ok) x.passed++; }
console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, total: results.length, groups, failures: results.filter((r) => !r.ok) }, null, 2));
