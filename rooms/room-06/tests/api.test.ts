/** Talks to the real app over HTTP. Run `npm run build` first. */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { addDays, dateAt } from "../lib/booking/dates.ts";
import type { Booking } from "../lib/booking/store.ts";

const root = join(import.meta.dirname, "..");
const PORT = 4300 + (process.pid % 500);
const base = `http://127.0.0.1:${PORT}/api`;
// The folder does not exist yet: the app has to create it.
const parent = mkdtempSync(join(tmpdir(), "drowned-light-api-"));
const dataDir = join(parent, "not", "there", "yet");
const today = dateAt(Date.now());
const day = (n: number) => addDays(today, n);
let server: ChildProcess;

async function start(holdSeconds = "2") {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, HOLD_SECONDS: holdSeconds },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/room`).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The app did not start.");
}

/** SIGKILL: no chance to tidy up, like a power cut. */
async function kill() {
  const gone = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGKILL");
  await gone;
}

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(base + path, {
    method,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const json = await response.json();
  if (response.status >= 400) {
    assert.deepEqual(Object.keys(json), ["error"]);
    assert.equal(typeof json.error, "string");
    assert.ok(json.error.length > 5);
  }
  return { status: response.status, json };
}
const book = (checkIn: string, checkOut: string, extra: object = {}) =>
  call("POST", "/bookings", { guestName: "Ada Lovelace", checkIn, checkOut, ...extra });

const options = { skip: !existsSync(join(root, ".next", "BUILD_ID")) && "run npm run build first" };
before(() => (options.skip ? undefined : start()));
after(async () => {
  if (server) await kill();
  rmSync(parent, { recursive: true, force: true });
});

test("starts empty and describes the room", options, async () => {
  assert.deepEqual(await call("GET", "/bookings"), { status: 200, json: { bookings: [] } });
  const { json } = await call("GET", "/room");
  assert.deepEqual(Object.keys(json).sort(), ["description", "name", "pricePerNight"]);
  assert.ok(Number.isInteger(json.pricePerNight) && json.pricePerNight > 0);
});

test("a booking has exactly the fields of the spec, and the guest cannot set the price", options, async () => {
  const { json: room } = await call("GET", "/room");
  const { status, json } = await book(day(100), day(103), { totalPrice: 1, status: "held", id: "x", refundAmount: 5 });
  assert.equal(status, 201);
  assert.deepEqual(json, {
    id: json.id,
    guestName: "Ada Lovelace",
    checkIn: day(100),
    checkOut: day(103),
    totalPrice: 3 * room.pricePerNight,
    status: "confirmed",
    holdExpiresAt: null,
    refundAmount: 0,
  });
  assert.deepEqual((await call("GET", `/bookings/${json.id}`)).json, json);
  const { json: nights } = await call("GET", `/availability?from=${day(99)}&to=${day(104)}`);
  assert.deepEqual(nights, {
    nights: [99, 100, 101, 102, 103].map((n) => ({ date: day(n), available: n === 99 || n === 103 })),
  });
  assert.equal((await book(day(103), day(104))).status, 201, "check-out day is free");
  assert.equal((await book(day(98), day(100))).status, 201, "can end where another begins");
  assert.equal((await book(day(102), day(105))).status, 409);
});

test("invalid requests are refused with 400", options, async () => {
  const good = { guestName: "Ada", checkIn: day(200), checkOut: day(202) };
  const bad: unknown[] = [
    "", "{", "[]", "null", "7", '"text"',
    { ...good, guestName: undefined }, { ...good, guestName: "" }, { ...good, guestName: " \t " },
    { ...good, guestName: 5 }, { ...good, guestName: "x".repeat(101) },
    { ...good, checkIn: undefined }, { ...good, checkOut: undefined }, { ...good, checkIn: 20270301 },
    { ...good, checkIn: "2027-02-30", checkOut: "2027-03-03" }, { ...good, checkIn: "2027-13-01" },
    { ...good, checkOut: "2029-02-29" }, { ...good, checkIn: "2027-3-1" }, { ...good, checkIn: `${day(200)}T00:00:00Z` },
    { ...good, checkIn: day(-1) }, { ...good, checkOut: good.checkIn }, { ...good, checkOut: day(199) },
    { ...good, checkOut: day(231) }, { ...good, hold: true, waitlist: true }, { ...good, hold: "true" },
    { ...good, waitlist: 1 }, { ...good, hold: null },
  ];
  for (const body of bad) {
    assert.equal((await call("POST", "/bookings", body)).status, 400, JSON.stringify(body));
  }
  for (const query of [
    "", `?from=${day(1)}`, `?to=${day(1)}`, `?from=x&to=y`, `?from=${day(2)}&to=${day(1)}`,
    "?from=2027-02-30&to=2027-03-02",
  ]) {
    assert.equal((await call("GET", `/availability${query}`)).status, 400, query);
  }
  const { json: free } = await call("GET", `/availability?from=${day(199)}&to=${day(232)}`);
  assert.ok(free.nights.every((n: { available: boolean }) => n.available));
  for (const [method, path] of [["GET", ""], ["PATCH", ""], ["DELETE", ""], ["POST", "/confirm"]]) {
    assert.equal((await call(method, `/bookings/nobody${path}`, method === "PATCH" ? good : undefined)).status, 404);
  }
  assert.equal((await call("GET", "/nothing/here")).status, 404);
});

test("the edges of what is valid are accepted", options, async () => {
  const name = `${"é".repeat(60)}${"🐋".repeat(40)}`;
  const long = await book(day(300), day(330), { guestName: `  ${name}  `, hold: false, waitlist: false });
  assert.equal(long.status, 201);
  assert.equal(long.json.guestName, name);
  const tonight = await book(today, day(1));
  assert.equal(tonight.status, 201);
  assert.equal((await call("DELETE", `/bookings/${tonight.json.id}`)).json.refundAmount, 0);
  assert.deepEqual((await call("GET", `/availability?from=${today}&to=${today}`)).json, { nights: [] });
});

test("fifty guests ask for the same night at once and one gets it", options, async () => {
  const answers = await Promise.all(
    Array.from({ length: 50 }, (_, i) => book(day(400), day(402), i % 2 ? { hold: true } : {})),
  );
  assert.equal(answers.filter((a) => a.status === 201).length, 1);
  assert.equal(answers.filter((a) => a.status === 409).length, 49);
  const winner = answers.find((a) => a.status === 201)!.json as Booking;
  await call("DELETE", `/bookings/${winner.id}`);
});

test("many changes at once never give one night to two guests", options, async () => {
  const mine = await Promise.all(
    Array.from({ length: 15 }, (_, i) => book(day(500 + i * 2), day(502 + i * 2))),
  );
  await Promise.all([
    ...mine.map(({ json }, i) =>
      i % 3 ? call("PATCH", `/bookings/${json.id}`, { checkIn: day(510 + i), checkOut: day(513 + i) })
            : call("DELETE", `/bookings/${json.id}`)),
    ...Array.from({ length: 40 }, (_, i) => book(day(500 + i), day(503 + i), { waitlist: true })),
  ]);
  const { json } = await call("GET", "/bookings");
  const seen = new Set<string>();
  for (const b of json.bookings as Booking[]) {
    if (b.status !== "confirmed" && b.status !== "held") continue;
    for (let night = b.checkIn; night < b.checkOut; night = addDays(night, 1)) {
      assert.ok(!seen.has(night), night);
      seen.add(night);
    }
  }
  for (const b of json.bookings as Booking[]) {
    if (b.status !== "waiting") continue;
    let blocked = false;
    for (let night = b.checkIn; night < b.checkOut; night = addDays(night, 1)) blocked ||= seen.has(night);
    assert.ok(blocked, "a waiting guest whose nights are all free should have been served");
  }
});

test("bookings, holds and waiting places survive a crash, and a hold still ends on time", options, async () => {
  const hold = (await book(day(600), day(602), { hold: true })).json as Booking;
  const waiting = (await book(day(600), day(601), { waitlist: true })).json as Booking;
  assert.equal(waiting.status, "waiting");
  const before = (await call("GET", "/bookings")).json;
  await kill();
  await start("9999"); // A longer hold time must not stretch a hold that already exists.
  const now = Date.now();
  const list = (await call("GET", "/bookings")).json;
  if (now < Date.parse(hold.holdExpiresAt!)) assert.deepEqual(list, before);
  await new Promise((r) => setTimeout(r, Math.max(0, Date.parse(hold.holdExpiresAt!) - Date.now()) + 5));
  assert.equal((await book(day(600), day(601))).status, 409, "the waiting guest was first");
  assert.equal((await call("GET", `/bookings/${hold.id}`)).json.status, "expired");
  assert.equal((await call("GET", `/bookings/${waiting.id}`)).json.status, "confirmed");
});
