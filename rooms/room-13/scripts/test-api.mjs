// End-to-end tests of the booking API against SPEC.md.
// Usage: npm run build && node scripts/test-api.mjs
// Starts its own production server(s) on a scratch DATA_DIR.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const NEXT = require.resolve("next/dist/bin/next");
const PORT = Number(process.env.TEST_PORT || 3987);
const BASE = `http://127.0.0.1:${PORT}`;
const scratchRoot = mkdtempSync(path.join(process.env.TEST_TMP || tmpdir(), "room13-api-"));

let server = null;
let dataDir = "";
let serverLog = "";

async function start({ holdSeconds, data, env = {} } = {}) {
  dataDir = data ?? path.join(mkdtempSync(path.join(scratchRoot, "run-")), "nested", "data");
  const childEnv = { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ...env };
  if (holdSeconds === undefined) delete childEnv.HOLD_SECONDS;
  else childEnv.HOLD_SECONDS = String(holdSeconds);
  serverLog = "";
  server = spawn(process.execPath, [NEXT, "start"], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", (d) => (serverLog += d));
  server.stderr.on("data", (d) => (serverLog += d));
  for (let i = 0; i < 200; i++) {
    try {
      const res = await fetch(`${BASE}/api/room`);
      if (res.ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error("server did not start:\n" + serverLog);
}

async function stop(signal = "SIGTERM") {
  if (!server) return;
  const child = server;
  server = null;
  await new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill(signal);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, url, body, raw) {
  const res = await fetch(BASE + url, {
    method,
    headers: body === undefined && raw === undefined ? {} : { "Content-Type": "application/json" },
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, body: json, text };
}

const get = (url) => call("GET", url);
const post = (url, body) => call("POST", url, body);
const patch = (url, body) => call("PATCH", url, body);
const del = (url) => call("DELETE", url);
const book = (checkIn, checkOut, extra = {}, guestName = "Ada Lovelace") =>
  post("/api/bookings", { guestName, checkIn, checkOut, ...extra });

// Days are offsets from today (UTC), as in the spec.
const DAY = 86_400_000;
const day = (offset) => new Date(Math.floor(Date.now() / DAY) * DAY + offset * DAY).toISOString().slice(0, 10);

let failures = 0;
let passed = 0;
function check(condition, label, detail) {
  if (condition) passed++;
  else {
    failures++;
    console.log("  FAIL:", label, detail === undefined ? "" : JSON.stringify(detail));
  }
}
function expectError(res, status, label) {
  check(res.status === status, `${label}: status ${status}`, { got: res.status, body: res.body });
  check(typeof res.body?.error === "string" && res.body.error.length > 0, `${label}: error message`, res.text);
}
function expectBooking(res, status, fields, label) {
  check(res.status === status, `${label}: status ${status}`, { got: res.status, body: res.body });
  for (const [key, value] of Object.entries(fields)) {
    check(res.body?.[key] === value, `${label}: ${key} = ${value}`, res.body);
  }
}

const BOOKING_KEYS = "checkIn,checkOut,guestName,holdExpiresAt,id,refundAmount,status,totalPrice";

async function basics() {
  console.log("room, availability, validation");
  await start({});
  const room = await get("/api/room");
  check(room.status === 200, "room 200");
  check(typeof room.body.name === "string" && typeof room.body.description === "string", "room strings");
  check(Number.isInteger(room.body.pricePerNight) && room.body.pricePerNight > 0, "room price");
  const price = room.body.pricePerNight;
  check(existsSync(dataDir), "DATA_DIR created", dataDir);

  const a = await get(`/api/availability?from=${day(0)}&to=${day(40)}`);
  check(a.status === 200 && a.body.nights.length === 40, "availability length");
  check(a.body.nights.every((n, i) => n.date === day(i) && n.available === true), "availability order/open");
  const empty = await get(`/api/availability?from=${day(3)}&to=${day(3)}`);
  check(empty.status === 200 && empty.body.nights.length === 0, "from == to is empty");
  expectError(await get(`/api/availability?from=${day(3)}&to=${day(1)}`), 400, "to < from");
  expectError(await get(`/api/availability?from=2027-02-30&to=2027-03-02`), 400, "bad from");
  expectError(await get(`/api/availability?from=2027-03-01`), 400, "missing to");
  expectError(await get(`/api/availability`), 400, "missing both");
  expectError(await get(`/api/availability?from=0001-01-01&to=9999-01-01`), 400, "huge range");

  const list0 = await get("/api/bookings");
  check(list0.status === 200 && Array.isArray(list0.body.bookings) && list0.body.bookings.length === 0, "empty list");

  const bad = [
    ["empty name", { guestName: "", checkIn: day(5), checkOut: day(7) }],
    ["blank name", { guestName: "   \t ", checkIn: day(5), checkOut: day(7) }],
    ["101 chars", { guestName: "x".repeat(101), checkIn: day(5), checkOut: day(7) }],
    ["numeric name", { guestName: 42, checkIn: day(5), checkOut: day(7) }],
    ["missing name", { checkIn: day(5), checkOut: day(7) }],
    ["null name", { guestName: null, checkIn: day(5), checkOut: day(7) }],
    ["missing checkIn", { guestName: "A", checkOut: day(7) }],
    ["missing checkOut", { guestName: "A", checkIn: day(5) }],
    ["impossible date", { guestName: "A", checkIn: "2027-02-30", checkOut: "2027-03-02" }],
    ["month 13", { guestName: "A", checkIn: "2027-13-01", checkOut: "2027-13-03" }],
    ["short year", { guestName: "A", checkIn: "27-01-01", checkOut: "27-01-03" }],
    ["timestamp", { guestName: "A", checkIn: day(5) + "T00:00:00Z", checkOut: day(7) }],
    ["number date", { guestName: "A", checkIn: 20270101, checkOut: day(7) }],
    ["yesterday", { guestName: "A", checkIn: day(-1), checkOut: day(2) }],
    ["zero nights", { guestName: "A", checkIn: day(5), checkOut: day(5) }],
    ["backwards", { guestName: "A", checkIn: day(7), checkOut: day(5) }],
    ["31 nights", { guestName: "A", checkIn: day(100), checkOut: day(131) }],
    ["hold+waitlist", { guestName: "A", checkIn: day(5), checkOut: day(7), hold: true, waitlist: true }],
    ["hold string", { guestName: "A", checkIn: day(5), checkOut: day(7), hold: "true" }],
    ["waitlist number", { guestName: "A", checkIn: day(5), checkOut: day(7), waitlist: 1 }],
    ["hold null", { guestName: "A", checkIn: day(5), checkOut: day(7), hold: null }],
    ["array body", [1, 2]],
    ["string body", "hello"],
    ["null body", null],
  ];
  for (const [label, body] of bad) expectError(await post("/api/bookings", body), 400, "POST " + label);
  expectError(await call("POST", "/api/bookings", undefined, "{not json"), 400, "POST broken JSON");
  expectError(await call("POST", "/api/bookings"), 400, "POST no body");
  expectError(await call("POST", "/api/bookings", undefined, JSON.stringify({ guestName: "a".repeat(100_000) })), 400, "POST oversized");
  check((await get("/api/bookings")).body.bookings.length === 0, "nothing created by bad requests");

  const first = await book(day(10), day(13), { totalPrice: 1, price: 1, status: "cancelled", id: "mine" });
  expectBooking(first, 201, { guestName: "Ada Lovelace", checkIn: day(10), checkOut: day(13), totalPrice: 3 * price, status: "confirmed", holdExpiresAt: null, refundAmount: 0 }, "create");
  check(Object.keys(first.body).sort().join() === BOOKING_KEYS, "booking has exactly the spec's keys", Object.keys(first.body));
  check(typeof first.body.id === "string" && first.body.id !== "mine", "server chooses id");

  expectError(await book(day(10), day(13)), 409, "exact overlap");
  expectError(await book(day(12), day(14)), 409, "tail overlap");
  expectError(await book(day(8), day(11)), 409, "head overlap");
  expectError(await book(day(9), day(20)), 409, "superset");
  expectError(await book(day(11), day(12)), 409, "subset");
  expectBooking(await book(day(13), day(15)), 201, { status: "confirmed" }, "check-in on check-out day");
  expectBooking(await book(day(8), day(10)), 201, { status: "confirmed" }, "check-out on check-in day");
  expectBooking(await book(day(0), day(1), {}, "  Trim Me  "), 201, { guestName: "Trim Me" }, "today, trimmed name");
  expectBooking(await book(day(40), day(41), {}, "  " + "y".repeat(100) + "  "), 201, { guestName: "y".repeat(100) }, "100 chars plus padding");
  expectBooking(await book(day(42), day(43), {}, "🐙".repeat(100)), 201, {}, "100 emoji");
  expectBooking(await book(day(100), day(130)), 201, { totalPrice: 30 * price }, "30 nights");

  const avail = await get(`/api/availability?from=${day(7)}&to=${day(16)}`);
  check(avail.body.nights.map((n) => (n.available ? "." : "x")).join("") === ".xxxxxxx.", "availability reflects bookings", avail.body.nights);

  const byId = await get(`/api/bookings/${first.body.id}`);
  check(byId.status === 200 && byId.body.id === first.body.id, "get by id");
  expectError(await get("/api/bookings/nope"), 404, "get unknown");
  expectError(await get("/api/bookings/nope/what"), 404, "unknown subpath");
  expectError(await get("/api/nothing"), 404, "unknown api route");
  expectError(await post("/api/bookings/nope/confirm"), 404, "confirm unknown");
  expectError(await del("/api/bookings/nope"), 404, "delete unknown");
  expectError(await patch("/api/bookings/nope", { checkIn: day(50), checkOut: day(51) }), 404, "patch unknown");

  const listed = (await get("/api/bookings")).body.bookings;
  check(listed[0].id === first.body.id, "list is oldest first", listed.map((b) => b.checkIn));
  check(listed.length === 7, "list count", listed.length);
  await stop();
}

async function moving() {
  console.log("moving bookings");
  await start({});
  const price = (await get("/api/room")).body.pricePerNight;
  const a = (await book(day(20), day(24))).body;
  const b = (await book(day(26), day(28))).body;

  expectBooking(await patch(`/api/bookings/${a.id}`, { checkIn: day(22), checkOut: day(26) }), 200, { id: a.id, checkIn: day(22), checkOut: day(26), totalPrice: 4 * price, status: "confirmed" }, "overlapping own nights");
  expectError(await patch(`/api/bookings/${a.id}`, { checkIn: day(24), checkOut: day(27) }), 409, "into another");
  expectBooking(await get(`/api/bookings/${a.id}`), 200, { checkIn: day(22), checkOut: day(26), totalPrice: 4 * price }, "unchanged after refusal");
  const nights = (await get(`/api/availability?from=${day(20)}&to=${day(29)}`)).body.nights;
  check(nights.map((n) => (n.available ? "." : "x")).join("") === "..xxxxxx.", "nights follow the move", nights);
  expectBooking(await patch(`/api/bookings/${a.id}`, { checkIn: day(22), checkOut: day(23) }), 200, { totalPrice: price }, "shrink");
  expectBooking(await patch(`/api/bookings/${a.id}`, { checkIn: day(22), checkOut: day(23) }), 200, { totalPrice: price }, "same dates");
  expectError(await patch(`/api/bookings/${a.id}`, { checkIn: day(22) }), 400, "one date only");
  expectError(await patch(`/api/bookings/${a.id}`, { checkIn: day(-2), checkOut: day(2) }), 400, "move into past");
  expectError(await patch(`/api/bookings/${a.id}`, { checkIn: day(30), checkOut: day(61) }), 400, "move 31 nights");
  expectError(await call("PATCH", `/api/bookings/${a.id}`, undefined, "nope"), 400, "move broken JSON");

  const held = (await book(day(50), day(52), { hold: true })).body;
  expectError(await patch(`/api/bookings/${held.id}`, { checkIn: day(60), checkOut: day(62) }), 409, "move held");
  const waiting = (await book(day(50), day(52), { waitlist: true })).body;
  expectError(await patch(`/api/bookings/${waiting.id}`, { checkIn: day(60), checkOut: day(62) }), 409, "move waiting");
  await del(`/api/bookings/${b.id}`);
  expectError(await patch(`/api/bookings/${b.id}`, { checkIn: day(60), checkOut: day(62) }), 409, "move cancelled");

  // A move frees nights: the waiting list must be served in the same step.
  const c = (await book(day(70), day(72))).body;
  const w = (await book(day(70), day(72), { waitlist: true }, "Waiting One")).body;
  check(w.status === "waiting", "queued");
  await patch(`/api/bookings/${c.id}`, { checkIn: day(75), checkOut: day(77) });
  expectBooking(await get(`/api/bookings/${w.id}`), 200, { status: "confirmed" }, "served after move");
  expectError(await book(day(70), day(72)), 409, "newcomer cannot take them");
  await stop();
}

async function cancelling() {
  console.log("cancelling and refunds");
  await start({});
  const price = (await get("/api/room")).body.pricePerNight;
  for (const [offset, share] of [[0, 0], [1, 0], [2, 0.5], [6, 0.5], [7, 1], [30, 1]]) {
    const made = (await book(day(offset), day(offset + 1))).body;
    const gone = await del(`/api/bookings/${made.id}`);
    expectBooking(gone, 200, { status: "cancelled", refundAmount: Math.floor(price * share), totalPrice: price }, `refund ${offset} days out`);
    const again = await del(`/api/bookings/${made.id}`);
    expectBooking(again, 200, { status: "cancelled", refundAmount: Math.floor(price * share) }, `cancel twice (${offset})`);
    expectError(await post(`/api/bookings/${made.id}/confirm`), 409, `confirm cancelled (${offset})`);
  }
  const held = (await book(day(9), day(11), { hold: true })).body;
  expectBooking(await del(`/api/bookings/${held.id}`), 200, { status: "cancelled", refundAmount: 0, holdExpiresAt: null }, "cancel held");
  const blocker = (await book(day(12), day(14))).body;
  const waiting = (await book(day(12), day(14), { waitlist: true })).body;
  expectError(await post(`/api/bookings/${waiting.id}/confirm`), 409, "confirm waiting");
  expectBooking(await del(`/api/bookings/${waiting.id}`), 200, { status: "cancelled", refundAmount: 0 }, "cancel waiting");
  await del(`/api/bookings/${blocker.id}`);
  expectBooking(await get(`/api/bookings/${waiting.id}`), 200, { status: "cancelled" }, "cancelled waiter stays cancelled");
  await stop();
}

async function waitingList() {
  console.log("waiting list order");
  await start({});
  const a = (await book(day(10), day(14))).body;
  const free = await book(day(20), day(22), { waitlist: true });
  expectBooking(free, 201, { status: "confirmed" }, "waitlist on free nights confirms");
  const w1 = (await book(day(10), day(14), { waitlist: true }, "First")).body;
  const w2 = (await book(day(10), day(12), { waitlist: true }, "Second")).body;
  const w3 = (await book(day(12), day(16), { waitlist: true }, "Third")).body;
  const w4 = (await book(day(12), day(14), { waitlist: true }, "Fourth")).body;
  check([w1, w2, w3, w4].every((w) => w.status === "waiting"), "all queued");
  const blocker = (await book(day(14), day(16))).body;
  await del(`/api/bookings/${a.id}`);
  const status = async (b) => (await get(`/api/bookings/${b.id}`)).body.status;
  check((await status(w1)) === "confirmed", "oldest gets the whole stay");
  check((await status(w2)) === "waiting", "second keeps place");
  check((await status(w3)) === "waiting", "third keeps place");
  await del(`/api/bookings/${w1.id}`);
  check((await status(w2)) === "confirmed", "second served next");
  check((await status(w3)) === "waiting", "third skipped (nights 14-16 taken)");
  check((await status(w4)) === "confirmed", "fourth fits and is served");
  await del(`/api/bookings/${w4.id}`);
  check((await status(w3)) === "waiting", "third still blocked");
  await del(`/api/bookings/${blocker.id}`);
  check((await status(w3)) === "confirmed", "third served once it fits");
  await stop();
}

async function holds() {
  console.log("holds (short HOLD_SECONDS)");
  await start({ holdSeconds: 2 });
  const price = (await get("/api/room")).body.pricePerNight;
  const before = Date.now();
  const held = await book(day(10), day(12), { hold: true });
  expectBooking(held, 201, { status: "held", totalPrice: 2 * price, refundAmount: 0 }, "hold");
  const expires = Date.parse(held.body.holdExpiresAt);
  check(expires >= before + 2000 && expires <= Date.now() + 2000, "expiry is HOLD_SECONDS ahead", held.body);
  check(held.body.holdExpiresAt === new Date(expires).toISOString(), "expiry is an ISO UTC string");
  expectError(await book(day(10), day(12)), 409, "held nights are taken");
  const kept = (await book(day(20), day(22), { hold: true })).body;
  expectBooking(await post(`/api/bookings/${kept.id}/confirm`), 200, { status: "confirmed", holdExpiresAt: null }, "confirm");
  expectBooking(await post(`/api/bookings/${kept.id}/confirm`), 200, { status: "confirmed", id: kept.id }, "confirm twice");
  const queued = (await book(day(10), day(12), { waitlist: true }, "Patient")).body;

  await sleep(2400);
  const nights = (await get(`/api/availability?from=${day(10)}&to=${day(12)}`)).body.nights;
  check(nights.every((n) => !n.available), "expired nights passed straight to the waiter", nights);
  expectBooking(await get(`/api/bookings/${held.body.id}`), 200, { status: "expired", holdExpiresAt: null, refundAmount: 0 }, "expired");
  expectBooking(await get(`/api/bookings/${queued.id}`), 200, { status: "confirmed" }, "waiter confirmed");
  expectError(await post(`/api/bookings/${held.body.id}/confirm`), 409, "confirm expired");
  expectError(await del(`/api/bookings/${held.body.id}`), 409, "cancel expired");
  expectError(await patch(`/api/bookings/${held.body.id}`, { checkIn: day(30), checkOut: day(31) }), 409, "move expired");
  expectBooking(await get(`/api/bookings/${kept.id}`), 200, { status: "confirmed" }, "confirmed hold survives");

  // A hold that runs out must be reported even by a request that is itself refused.
  const h = (await book(day(40), day(41), { hold: true })).body;
  await sleep(2200);
  expectError(await post(`/api/bookings/${h.id}/confirm`), 409, "first request after expiry is the confirm");
  expectBooking(await get(`/api/bookings/${h.id}`), 200, { status: "expired" }, "and it stays expired");
  await stop();

  console.log("default hold length");
  await start({});
  const def = (await book(day(5), day(6), { hold: true })).body;
  const ahead = (Date.parse(def.holdExpiresAt) - Date.now()) / 1000;
  check(ahead > 595 && ahead <= 600, "600 seconds by default", ahead);
  await stop();
}

async function restarts() {
  console.log("persistence, expiry while the app is down");
  await start({ holdSeconds: 8 });
  const a = (await book(day(10), day(12))).body;
  const h = (await book(day(12), day(14), { hold: true })).body;
  const w = (await book(day(10), day(12), { waitlist: true })).body;
  const before = (await get("/api/bookings")).body;
  const dir = dataDir;
  await stop("SIGKILL");
  await start({ holdSeconds: 600, data: dir });
  const after = (await get("/api/bookings")).body;
  check(JSON.stringify(before) === JSON.stringify(after), "bookings survive a hard kill, hold not extended", { before, after });
  await stop();

  await sleep(8500);
  await start({ holdSeconds: 8, data: dir });
  expectBooking(await get(`/api/bookings/${h.id}`), 200, { status: "expired" }, "hold ran out while down");
  expectBooking(await get(`/api/bookings/${a.id}`), 200, { status: "confirmed" }, "confirmed kept");
  expectBooking(await get(`/api/bookings/${w.id}`), 200, { status: "waiting" }, "waiter kept");
  await stop();

  // Exact-time ordering: H1 (nights 30-32) runs out before H2 (nights 32-34).
  // Handled at their own instants, the short waiter W2 gets 30-32 when H1 ends,
  // so the older W1 (30-34) can no longer fit. Handled lazily in one lump, W1
  // would wrongly win.
  await start({ holdSeconds: 3 });
  const dir2 = dataDir;
  const h1 = (await book(day(30), day(32), { hold: true })).body;
  await sleep(1500);
  const h2 = (await book(day(32), day(34), { hold: true })).body;
  const w1 = (await book(day(30), day(34), { waitlist: true }, "W1")).body;
  const w2 = (await book(day(30), day(32), { waitlist: true }, "W2")).body;
  await stop();
  await sleep(4000);
  await start({ holdSeconds: 3, data: dir2 });
  expectBooking(await get(`/api/bookings/${w2.id}`), 200, { status: "confirmed" }, "W2 served at H1's instant");
  expectBooking(await get(`/api/bookings/${w1.id}`), 200, { status: "waiting" }, "W1 does not fit later");
  expectBooking(await get(`/api/bookings/${h1.id}`), 200, { status: "expired" }, "h1 expired");
  expectBooking(await get(`/api/bookings/${h2.id}`), 200, { status: "expired" }, "h2 expired");
  const nights = (await get(`/api/availability?from=${day(32)}&to=${day(34)}`)).body.nights;
  check(nights.every((n) => n.available), "H2's nights are free", nights);
  await stop();
}

async function crowd() {
  console.log("many guests at once");
  await start({});
  const rush = await Promise.all(Array.from({ length: 60 }, (_, i) => book(day(10), day(13), {}, `Guest ${i}`)));
  check(rush.filter((r) => r.status === 201).length === 1, "exactly one wins the rush", rush.map((r) => r.status));
  check(rush.filter((r) => r.status === 409).length === 59, "everyone else is told no");

  const queue = await Promise.all(Array.from({ length: 40 }, (_, i) => book(day(20), day(23), { waitlist: true }, `Q${i}`)));
  check(queue.every((r) => r.status === 201), "all accepted");
  check(queue.filter((r) => r.body.status === "confirmed").length === 1, "one confirmed, rest waiting");
  const winner = queue.find((r) => r.body.status === "confirmed").body;
  await Promise.all(Array.from({ length: 20 }, () => del(`/api/bookings/${winner.id}`)));
  const list = (await get("/api/bookings")).body.bookings.filter((b) => b.checkIn === day(20));
  check(list.filter((b) => b.status === "confirmed").length === 1, "cancel storm serves exactly one waiter");
  check(list.filter((b) => b.status === "confirmed")[0].id === list.find((b) => b.status !== "cancelled").id, "and it is the oldest waiter");

  const mixed = await Promise.all(
    Array.from({ length: 120 }, (_, i) =>
      book(day(30 + (i % 17)), day(31 + (i % 17) + (i % 5)), { hold: i % 3 === 0 }, `M${i}`),
    ),
  );
  check(mixed.every((r) => r.status === 201 || r.status === 409), "no server errors under load", mixed.filter((r) => r.status >= 500).slice(0, 3));
  await checkInvariants("after the rush");
  await stop();
}

async function checkInvariants(label) {
  const bookings = (await get("/api/bookings")).body.bookings;
  const occupying = bookings.filter((b) => b.status === "held" || b.status === "confirmed");
  const taken = new Map();
  let overlaps = 0;
  for (const b of occupying) {
    for (let t = Date.parse(b.checkIn); t < Date.parse(b.checkOut); t += DAY) {
      const d = new Date(t).toISOString().slice(0, 10);
      if (taken.has(d)) overlaps++;
      taken.set(d, b.id);
    }
  }
  check(overlaps === 0, `${label}: no night is double booked`, overlaps);
  const nights = (await get(`/api/availability?from=${day(0)}&to=${day(200)}`)).body.nights;
  check(nights.every((n) => n.available === !taken.has(n.date)), `${label}: availability matches bookings`);
  const stuck = bookings.filter((b) => {
    if (b.status !== "waiting" || b.checkIn < day(0)) return false;
    for (let t = Date.parse(b.checkIn); t < Date.parse(b.checkOut); t += DAY) {
      if (taken.has(new Date(t).toISOString().slice(0, 10))) return false;
    }
    return true;
  });
  check(stuck.length === 0, `${label}: no waiter is left while their nights are free`, stuck);
}

// Random operations compared with a small independent model of the spec's rules.
async function randomised() {
  console.log("randomised comparison with a model");
  await start({});
  const price = (await get("/api/room")).body.pricePerNight;
  const model = [];
  let seed = Number(process.env.SEED || 20261224);
  const rand = (n) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const nightsOf = (s) => Array.from({ length: s.out - s.in }, (_, i) => s.in + i);
  const takenBy = (nightList, ignore) =>
    model.some((b) => b !== ignore && (b.status === "held" || b.status === "confirmed") && nightList.some((n) => n >= b.in && n < b.out));
  const serve = () => {
    for (const b of model) if (b.status === "waiting" && b.in >= 0 && !takenBy(nightsOf(b))) b.status = "confirmed";
  };
  const refund = (b) => (b.in >= 7 ? b.total : b.in >= 2 ? Math.floor(b.total / 2) : 0);
  let mismatches = 0;
  const same = (res, code, b, step, what) => {
    const ok =
      res.status === code &&
      (!b || (res.body.status === b.status && res.body.checkIn === day(b.in) && res.body.checkOut === day(b.out) && res.body.totalPrice === b.total && res.body.refundAmount === b.refund));
    if (!ok && mismatches++ < 5) console.log("  mismatch at", step, what, { expected: [code, b], got: [res.status, res.body] });
  };
  for (let step = 0; step < 600; step++) {
    const op = rand(10);
    const start_ = rand(24);
    const stay = { in: start_, out: start_ + 1 + rand(5) };
    if (op < 4 || model.length === 0) {
      const mode = rand(3); // 0 plain, 1 hold, 2 waitlist
      const taken = takenBy(nightsOf(stay));
      const res = await book(day(stay.in), day(stay.out), { hold: mode === 1, waitlist: mode === 2 }, `R${step}`);
      if (taken && mode !== 2) same(res, 409, null, step, "create");
      else {
        const b = { ...stay, total: (stay.out - stay.in) * price, refund: 0, status: taken ? "waiting" : mode === 1 ? "held" : "confirmed" };
        same(res, 201, b, step, "create");
        b.id = res.body.id;
        model.push(b);
      }
      continue;
    }
    const b = model[rand(model.length)];
    if (op < 6) {
      const res = await del(`/api/bookings/${b.id}`);
      if (b.status !== "cancelled") {
        const held = b.status === "held" || b.status === "confirmed";
        b.refund = b.status === "confirmed" ? refund(b) : 0;
        b.status = "cancelled";
        if (held) serve();
      }
      same(res, 200, b, step, "cancel");
    } else if (op < 8) {
      const res = await patch(`/api/bookings/${b.id}`, { checkIn: day(stay.in), checkOut: day(stay.out) });
      if (b.status !== "confirmed" || takenBy(nightsOf(stay), b)) same(res, 409, null, step, "move");
      else {
        Object.assign(b, stay, { total: (stay.out - stay.in) * price });
        serve();
        same(res, 200, b, step, "move");
      }
    } else if (op < 9) {
      const res = await post(`/api/bookings/${b.id}/confirm`);
      if (b.status === "held") b.status = "confirmed";
      if (b.status === "confirmed") same(res, 200, b, step, "confirm");
      else same(res, 409, null, step, "confirm");
    } else {
      same(await get(`/api/bookings/${b.id}`), 200, b, step, "get");
    }
  }
  check(mismatches === 0, "600 random operations match the model", mismatches);
  const list = (await get("/api/bookings")).body.bookings;
  check(list.length === model.length && list.every((r, i) => r.id === model[i].id && r.status === model[i].status), "final list matches, in creation order");
  await checkInvariants("after random operations");
  await stop();
}

try {
  const only = process.argv[2];
  const suites = { basics, moving, cancelling, waitingList, holds, restarts, crowd, randomised };
  for (const [name, suite] of Object.entries(suites)) if (!only || only === name) await suite();
} catch (error) {
  failures++;
  console.error(error);
  console.error(serverLog.slice(-2000));
} finally {
  await stop();
  rmSync(scratchRoot, { recursive: true, force: true });
}
console.log(`\n${passed} checks passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
