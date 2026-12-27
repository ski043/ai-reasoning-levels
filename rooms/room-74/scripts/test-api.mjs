// End-to-end test of the booking API against the production build.
//   npm run build && node scripts/test-api.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PORT = Number(process.env.TEST_PORT || 3917);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = path.join(mkdtempSync(path.join(tmpdir(), "room74-")), "not-yet-created");
let server;
let passed = 0;
const failures = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function start(holdSeconds) {
  const env = { ...process.env, PORT: String(PORT), DATA_DIR: dataDir };
  if (holdSeconds === undefined) delete env.HOLD_SECONDS;
  else env.HOLD_SECONDS = String(holdSeconds);
  server = spawn("npm", ["start"], { env, stdio: "ignore", detached: true });
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    try {
      if ((await fetch(`${BASE}/api/room`)).ok) return;
    } catch {}
  }
  throw new Error("server did not start");
}

async function stop() {
  const exited = new Promise((r) => server.once("exit", r));
  process.kill(-server.pid, "SIGKILL"); // a crash, not a polite shutdown
  await exited;
  await sleep(200);
}

async function api(method, url, body, raw) {
  const res = await fetch(BASE + url, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, body: json };
}

function check(name, condition, detail) {
  if (condition) passed++;
  else failures.push(`${name}${detail !== undefined ? `  →  ${JSON.stringify(detail)}` : ""}`);
}

const today = () => new Date().toISOString().slice(0, 10);
const plus = (n, from = today()) => new Date(Date.parse(from) + n * 86400000).toISOString().slice(0, 10);
const book = (guestName, checkIn, checkOut, extra = {}) =>
  api("POST", "/api/bookings", { guestName, checkIn, checkOut, ...extra });
const get = async (id) => (await api("GET", `/api/bookings/${id}`)).body;
const PRICE_KEYS = ["id", "guestName", "checkIn", "checkOut", "totalPrice", "status", "holdExpiresAt", "refundAmount"];

async function main() {
  await start();
  /* ---- room & availability ---- */
  const room = await api("GET", "/api/room");
  check("room 200", room.status === 200);
  check("room shape", room.body.name && room.body.description && room.body.pricePerNight > 0, room.body);
  const price = room.body.pricePerNight;

  let r = await api("GET", "/api/availability?from=2028-02-27&to=2028-03-02");
  check("availability 200", r.status === 200);
  check(
    "availability dates incl. leap day",
    r.body.nights.map((n) => n.date).join() === "2028-02-27,2028-02-28,2028-02-29,2028-03-01",
    r.body,
  );
  check("all free", r.body.nights.every((n) => n.available === true));
  for (const q of ["", "?from=2027-01-01", "?from=2027-02-30&to=2027-03-02", "?from=2027-03-02&to=2027-03-01", "?from=x&to=y", "?from=0001-01-01&to=9999-01-01"]) {
    r = await api("GET", `/api/availability${q}`);
    check(`availability 400 for ${q || "(none)"}`, r.status === 400 && typeof r.body?.error === "string", r);
  }

  /* ---- validation ---- */
  const d = plus(100);
  const bad = [
    ["missing name", { checkIn: d, checkOut: plus(101) }],
    ["blank name", { guestName: "   ", checkIn: d, checkOut: plus(101) }],
    ["long name", { guestName: "a".repeat(101), checkIn: d, checkOut: plus(101) }],
    ["number name", { guestName: 7, checkIn: d, checkOut: plus(101) }],
    ["no dates", { guestName: "A" }],
    ["bad date", { guestName: "A", checkIn: "2027-13-01", checkOut: "2027-13-02" }],
    ["not a real date", { guestName: "A", checkIn: "2027-02-29", checkOut: "2027-03-02" }],
    ["short format", { guestName: "A", checkIn: "2027-3-1", checkOut: "2027-03-02" }],
    ["past", { guestName: "A", checkIn: plus(-1), checkOut: plus(2) }],
    ["zero nights", { guestName: "A", checkIn: d, checkOut: d }],
    ["reversed", { guestName: "A", checkIn: plus(105), checkOut: d }],
    ["31 nights", { guestName: "A", checkIn: d, checkOut: plus(131) }],
    ["hold+waitlist", { guestName: "A", checkIn: d, checkOut: plus(101), hold: true, waitlist: true }],
    ["hold not boolean", { guestName: "A", checkIn: d, checkOut: plus(101), hold: "yes" }],
    ["waitlist not boolean", { guestName: "A", checkIn: d, checkOut: plus(101), waitlist: 1 }],
  ];
  for (const [name, body] of bad) {
    r = await api("POST", "/api/bookings", body);
    check(`400 ${name}`, r.status === 400 && typeof r.body?.error === "string", r);
  }
  for (const [name, raw] of [["not json", "{nope"], ["array", "[]"], ["null", "null"], ["empty", ""]]) {
    r = await api("POST", "/api/bookings", raw, true);
    check(`400 body ${name}`, r.status === 400 && typeof r.body?.error === "string", r);
  }
  check("nothing stored by bad requests", (await api("GET", "/api/bookings")).body.bookings.length === 0);

  /* ---- create ---- */
  r = await book("  Ada Lovelace  ", d, plus(103), { totalPrice: 1, pricePerNight: 1 });
  check("201 confirmed", r.status === 201 && r.body.status === "confirmed", r);
  check("exact fields", Object.keys(r.body).sort().join() === [...PRICE_KEYS].sort().join(), r.body);
  check("hotel sets price", r.body.totalPrice === 3 * price, r.body);
  check("nulls", r.body.holdExpiresAt === null && r.body.refundAmount === 0, r.body);
  check("name trimmed", r.body.guestName === "Ada Lovelace", r.body);
  const ada = r.body.id;
  r = await book("B", plus(102), plus(104));
  check("409 overlap", r.status === 409 && typeof r.body.error === "string", r);
  r = await book("B", plus(103), plus(105));
  check("check-out day is free", r.status === 201, r);
  const bob = r.body.id;
  r = await book("C", plus(99), d);
  check("night before is free", r.status === 201, r);
  r = await book("x".repeat(100), plus(200), plus(230));
  check("100 chars & 30 nights ok", r.status === 201, r);
  r = await book("Today", today(), plus(1));
  check("check-in today ok", r.status === 201, r);
  r = await api("GET", `/api/availability?from=${plus(99)}&to=${plus(106)}`);
  check("availability reflects", r.body.nights.map((n) => +n.available).join("") === "0000001", r.body);

  r = await book("W1", d, plus(103), { waitlist: true });
  check("waiting", r.status === 201 && r.body.status === "waiting" && r.body.totalPrice === 3 * price, r);
  const w1 = r.body.id;
  r = await book("W-free", plus(300), plus(301), { waitlist: true });
  check("waitlist but free → confirmed", r.status === 201 && r.body.status === "confirmed", r);

  /* ---- read ---- */
  r = await api("GET", "/api/bookings");
  check("list oldest first", r.body.bookings[0].id === ada && r.body.bookings.at(-2).id === w1, r.body);
  r = await api("GET", "/api/bookings/nope");
  check("404 get", r.status === 404 && r.body.error, r);
  r = await api("GET", "/api/nothing/here");
  check("404 json for unknown", r.status === 404 && r.body?.error, r);

  /* ---- confirm ---- */
  r = await book("H", plus(400), plus(402), { hold: true });
  const held = r.body;
  check("held", r.status === 201 && held.status === "held" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(held.holdExpiresAt), held);
  const secs = (Date.parse(held.holdExpiresAt) - Date.now()) / 1000;
  check("default hold 600 s", secs > 590 && secs <= 600, secs);
  check("held takes nights", (await book("X", plus(401), plus(402))).status === 409);
  check("patch held → 409", (await api("PATCH", `/api/bookings/${held.id}`, { checkIn: plus(410), checkOut: plus(411) })).status === 409);
  r = await api("POST", `/api/bookings/${held.id}/confirm`);
  check("confirm", r.status === 200 && r.body.status === "confirmed" && r.body.holdExpiresAt === null, r);
  r = await api("POST", `/api/bookings/${held.id}/confirm`);
  check("confirm again 200", r.status === 200 && r.body.status === "confirmed", r);
  check("confirm waiting 409", (await api("POST", `/api/bookings/${w1}/confirm`)).status === 409);
  check("confirm missing 404", (await api("POST", `/api/bookings/nope/confirm`)).status === 404);

  /* ---- move ---- */
  r = await api("PATCH", `/api/bookings/${held.id}`, { checkIn: plus(401), checkOut: plus(405) });
  check("move overlapping own nights", r.status === 200 && r.body.id === held.id && r.body.totalPrice === 4 * price, r);
  const before = await get(held.id);
  r = await api("PATCH", `/api/bookings/${held.id}`, { checkIn: d, checkOut: plus(101) });
  check("move onto taken → 409", r.status === 409 && r.body.error, r);
  check("unchanged after 409", JSON.stringify(await get(held.id)) === JSON.stringify(before));
  check("move 400", (await api("PATCH", `/api/bookings/${held.id}`, { checkIn: d })).status === 400);
  check("move past 400", (await api("PATCH", `/api/bookings/${held.id}`, { checkIn: plus(-2), checkOut: d })).status === 400);
  check("move 404", (await api("PATCH", `/api/bookings/nope`, { checkIn: d, checkOut: plus(101) })).status === 404);

  /* ---- waiting list order & skipping ---- */
  // nights 500-503 taken by two bookings; three waiters
  const a = (await book("A", plus(500), plus(502))).body.id;
  const b = (await book("B", plus(502), plus(504))).body.id;
  const q1 = (await book("Q1 needs both", plus(501), plus(503), { waitlist: true })).body.id;
  const q2 = (await book("Q2 first half", plus(500), plus(501), { waitlist: true })).body.id;
  const q3 = (await book("Q3 first half too", plus(500), plus(501), { waitlist: true })).body.id;
  await api("DELETE", `/api/bookings/${a}`);
  check("Q1 skipped (does not fit)", (await get(q1)).status === "waiting");
  check("Q2 served", (await get(q2)).status === "confirmed");
  check("Q3 still waiting", (await get(q3)).status === "waiting");
  await api("DELETE", `/api/bookings/${b}`);
  check("Q1 served after b leaves", (await get(q1)).status === "confirmed");
  check("new guest cannot jump the queue", (await book("Late", plus(501), plus(502))).status === 409);
  // moving frees nights
  await api("PATCH", `/api/bookings/${q2}`, { checkIn: plus(520), checkOut: plus(521) });
  check("Q3 served after move", (await get(q3)).status === "confirmed");

  /* ---- cancel & refunds ---- */
  r = await api("DELETE", `/api/bookings/${ada}`);
  check("full refund ≥7", r.status === 200 && r.body.status === "cancelled" && r.body.refundAmount === 3 * price, r);
  check("W1 promoted", (await get(w1)).status === "confirmed");
  r = await api("DELETE", `/api/bookings/${ada}`);
  check("cancel again unchanged", r.status === 200 && r.body.refundAmount === 3 * price, r);
  for (const [days, factor] of [[7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0]]) {
    // free the night first if the "today" booking is in the way
    for (const x of (await api("GET", "/api/bookings")).body.bookings) {
      if (x.status === "confirmed" && x.checkIn <= plus(days) && x.checkOut > plus(days)) await api("DELETE", `/api/bookings/${x.id}`);
    }
    const x = (await book(`refund ${days}`, plus(days), plus(days + 1))).body;
    r = await api("DELETE", `/api/bookings/${x.id}`);
    check(`refund at ${days} days`, r.body.refundAmount === Math.floor(price * factor), { got: r.body.refundAmount });
  }
  const h2 = (await book("held cancel", plus(600), plus(601), { hold: true })).body.id;
  r = await api("DELETE", `/api/bookings/${h2}`);
  check("cancel held, no refund", r.body.status === "cancelled" && r.body.refundAmount === 0 && r.body.holdExpiresAt === null, r);
  check("confirm cancelled 409", (await api("POST", `/api/bookings/${h2}/confirm`)).status === 409);
  check("patch cancelled 409", (await api("PATCH", `/api/bookings/${h2}`, { checkIn: plus(610), checkOut: plus(611) })).status === 409);
  check("delete missing 404", (await api("DELETE", `/api/bookings/nope`)).status === 404);

  /* ---- concurrency ---- */
  const rush = await Promise.all(Array.from({ length: 60 }, (_, i) => book(`rush ${i}`, plus(700), plus(702))));
  check("exactly one wins", rush.filter((x) => x.status === 201).length === 1, rush.map((x) => x.status).join(""));
  check("others get 409", rush.filter((x) => x.status === 409).length === 59);
  const mixed = await Promise.all(
    Array.from({ length: 80 }, (_, i) => book(`m${i}`, plus(800 + (i % 7)), plus(802 + (i % 7)), { hold: i % 2 === 0 })),
  );
  const winners = mixed.filter((x) => x.status === 201).map((x) => x.body);
  const nights = winners.flatMap((x) => [x.checkIn, plus(1, x.checkIn)]);
  check("no double booking", new Set(nights).size === nights.length, nights);

  /* ---- persistence across a crash ---- */
  const snapshot = (await api("GET", "/api/bookings")).body;
  await stop();
  await start(2);
  const again = (await api("GET", "/api/bookings")).body;
  check("bookings survive restart", JSON.stringify(snapshot) === JSON.stringify(again));
  check("restart does not extend holds", (await get(held.id)).holdExpiresAt === null);

  /* ---- hold expiry ---- */
  const h3 = (await book("Short", plus(900), plus(903), { hold: true })).body;
  const w3 = (await book("Waits", plus(901), plus(903), { waitlist: true })).body;
  check("w3 waiting", w3.status === "waiting", w3);
  await sleep(2300);
  r = await api("GET", `/api/availability?from=${plus(900)}&to=${plus(903)}`);
  check("expired frees / waiter takes", r.body.nights.map((n) => +n.available).join("") === "100", r.body);
  check("expired status", (await get(h3.id)).status === "expired" && (await get(h3.id)).holdExpiresAt === null);
  check("waiter confirmed", (await get(w3.id)).status === "confirmed");
  check("confirm expired 409", (await api("POST", `/api/bookings/${h3.id}/confirm`)).status === 409);
  check("delete expired 409", (await api("DELETE", `/api/bookings/${h3.id}`)).status === 409);
  check("patch expired 409", (await api("PATCH", `/api/bookings/${h3.id}`, { checkIn: plus(950), checkOut: plus(951) })).status === 409);

  /* ---- holds that run out while the app is down, in order ---- */
  // X (nights 1-2) is held first and runs out first; Y (night 3) a second later.
  const hx = (await book("X", plus(1000), plus(1002), { hold: true })).body;
  await sleep(1000);
  const hy = (await book("Y", plus(1002), plus(1003), { hold: true })).body;
  const wBig = (await book("wants 1-3, first in line", plus(1000), plus(1003), { waitlist: true })).body;
  const wSmall = (await book("wants 1, second in line", plus(1000), plus(1001), { waitlist: true })).body;
  await stop();
  await sleep(3000);
  await start(2);
  // Handled in order: when X ran out, only the small wish fitted.
  check("earlier expiry handled first", (await get(wSmall.id)).status === "confirmed", await get(wSmall.id));
  check("big wish not yet possible", (await get(wBig.id)).status === "waiting", await get(wBig.id));
  check("both expired", (await get(hx.id)).status === "expired" && (await get(hy.id)).status === "expired");
  await stop();
}

try {
  await main();
} catch (error) {
  failures.push(String(error.stack || error));
  try {
    await stop();
  } catch {}
}
rmSync(path.dirname(dataDir), { recursive: true, force: true });
console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  ✗ " + f);
process.exit(failures.length ? 1 : 0);
