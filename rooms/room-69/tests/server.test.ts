/** Talks to the real, built app over HTTP. Run `npm run build` first. */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { addDays, dateAt } from "../lib/booking/dates.ts";

const folder = mkdtempSync(join(tmpdir(), "hotel-"));
const dataDir = join(folder, "not", "there", "yet");
const today = dateAt(Date.now());
let server: ChildProcess | undefined;
let base = "";

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await new Promise((done) => probe.once("listening", done));
  const { port } = probe.address() as { port: number };
  await new Promise((done) => probe.close(done));
  return port;
}

async function start(holdSeconds?: string) {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: dataDir, NODE_ENV: "production" };
  if (holdSeconds !== undefined) env.HOLD_SECONDS = holdSeconds;
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start"], { env, stdio: "ignore" });
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      await fetch(`${base}/api/room`);
      return;
    } catch {
      await sleep(50);
    }
  }
  throw new Error("The server did not start.");
}

async function kill() {
  const ended = new Promise((done) => server!.once("exit", done));
  server!.kill("SIGKILL");
  await ended;
}

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(base + path, {
    method,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
  });
  const data = await response.json();
  if (response.status >= 400) {
    assert.equal(typeof data.error, "string");
    assert.deepEqual(Object.keys(data), ["error"]);
  }
  return { status: response.status, data, headers: response.headers };
}

const guest = (from: number, nights: number, extra = {}) => ({
  guestName: "Ada Lovelace", checkIn: addDays(today, from), checkOut: addDays(today, from + nights), ...extra,
});

before(() => start("2"));
after(async () => {
  await kill();
  rmSync(folder, { recursive: true });
});

test("starts with an empty data folder and creates it", async () => {
  assert.ok(existsSync(join(dataDir, "bookings.sqlite")));
  assert.deepEqual((await call("GET", "/api/bookings")).data, { bookings: [] });
});

test("describes the room and its availability", async () => {
  const { status, data } = await call("GET", "/api/room");
  assert.equal(status, 200);
  assert.ok(Number.isInteger(data.pricePerNight) && data.pricePerNight > 0);
  assert.equal(typeof data.name, "string");
  assert.equal(typeof data.description, "string");
  const nights = await call("GET", "/api/availability?from=2027-02-27&to=2027-03-02");
  assert.deepEqual(nights.data, {
    nights: ["2027-02-27", "2027-02-28", "2027-03-01"].map((date) => ({ date, available: true })),
  });
  for (const query of ["", "?from=2027-03-01", "?to=2027-03-01", "?from=2027-02-30&to=2027-03-04",
    "?from=2027-03-04&to=2027-03-01", "?from=x&to=y", "?from=0001-01-01&to=9999-12-31"]) {
    assert.equal((await call("GET", `/api/availability${query}`)).status, 400, query);
  }
  assert.deepEqual((await call("GET", "/api/availability?from=2027-03-01&to=2027-03-01")).data, { nights: [] });
});

test("answers malformed requests and unknown addresses with a clear error", async () => {
  for (const body of ["", "{", "null", "[]", '"x"', "{\"guestName\":\"\\ud800\"}", "x".repeat(200_000)]) {
    assert.equal((await call("POST", "/api/bookings", body)).status, 400);
  }
  for (const [method, path] of [["GET", ""], ["DELETE", ""], ["POST", "/confirm"]]) {
    assert.equal((await call(method, `/api/bookings/nobody${path}`)).status, 404);
    assert.equal((await call(method, `/api/bookings/${encodeURIComponent("a/../b' OR 1=1 --")}${path}`)).status, 404);
  }
  assert.equal((await call("PATCH", "/api/bookings/nobody", guest(1, 1))).status, 404);
  for (const path of ["/api", "/api/nothing/here", "/api/bookings/%ZZ", "/api/bookings/%E0%A4%A", "/api/bookings/%00"]) {
    assert.equal((await call("GET", path)).status, 404);
  }
  assert.equal((await call("PATCH", "/api/bookings/%ZZ", guest(1, 1))).status, 404);
  for (const [method, path] of [["PUT", "/api/bookings"], ["POST", "/api/room"], ["DELETE", "/api/availability"], ["GET", "/api/bookings/nobody/confirm"]]) {
    assert.equal((await call(method, path)).status, 405);
  }
  const preflight = await fetch(`${base}/api/bookings`, { method: "OPTIONS" });
  assert.ok(preflight.ok);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
});

test("only one of many simultaneous guests gets the room", async () => {
  const crowd = await Promise.all(
    Array.from({ length: 120 }, (_, i) => call("POST", "/api/bookings", guest(40 + (i % 3), 3, { guestName: `Guest ${i}`, hold: i % 2 === 0 }))),
  );
  assert.equal(crowd.filter((r) => r.status === 201).length, 1);
  assert.equal(crowd.filter((r) => r.status === 409).length, 119);
  const winner = crowd.find((r) => r.status === 201)!.data;
  await call("DELETE", `/api/bookings/${winner.id}`);
});

test("a crowded waiting list is served strictly in order", async () => {
  const first = (await call("POST", "/api/bookings", guest(60, 2))).data;
  await Promise.all(Array.from({ length: 40 }, (_, i) => call("POST", "/api/bookings", guest(60, 2, { guestName: `W${i}`, waitlist: true }))));
  const queue = (await call("GET", "/api/bookings")).data.bookings.filter((b: { status: string }) => b.status === "waiting");
  assert.equal(queue.length, 40);
  let current = first.id;
  for (const next of queue.slice(0, 10)) {
    // Newcomers try to slip in at the very moment the nights become free.
    const [cancelled, ...newcomers] = await Promise.all([
      call("DELETE", `/api/bookings/${current}`),
      ...Array.from({ length: 10 }, () => call("POST", "/api/bookings", guest(60, 1))),
    ]);
    assert.equal(cancelled.status, 200);
    assert.ok(newcomers.every((r) => r.status === 409));
    assert.equal((await call("GET", `/api/bookings/${next.id}`)).data.status, "confirmed");
    current = next.id;
  }
});

test("many guests at once never leave the books in a wrong state", async () => {
  const pick = (n: number) => Math.floor(Math.random() * n);
  await Promise.all(Array.from({ length: 25 }, async () => {
    const mine: string[] = [];
    for (let i = 0; i < 25; i++) {
      const stay = guest(100 + pick(20), 1 + pick(4), [{}, { hold: true }, { waitlist: true }][pick(3)]);
      const id = mine[pick(mine.length)];
      const kind = id ? pick(6) : 0;
      const result = kind < 3 ? await call("POST", "/api/bookings", stay)
        : kind === 3 ? await call("DELETE", `/api/bookings/${id}`)
        : kind === 4 ? await call("PATCH", `/api/bookings/${id}`, { checkIn: stay.checkIn, checkOut: stay.checkOut })
        : await call("POST", `/api/bookings/${id}/confirm`);
      assert.ok([200, 201, 409].includes(result.status), JSON.stringify(result.data));
      if (result.status === 201) mine.push(result.data.id);
    }
  }));
  const { bookings } = (await call("GET", "/api/bookings")).data;
  const taken = new Set<string>();
  for (const b of bookings) {
    if (b.status !== "held" && b.status !== "confirmed") continue;
    for (let day = b.checkIn; day < b.checkOut; day = addDays(day, 1)) {
      assert.ok(!taken.has(day), `two guests on ${day}`);
      taken.add(day);
    }
  }
  const { nights } = (await call("GET", `/api/availability?from=${addDays(today, 100)}&to=${addDays(today, 130)}`)).data;
  for (const night of nights) assert.equal(night.available, !taken.has(night.date));
  for (const b of bookings) {
    if (b.status !== "waiting") continue;
    let fits = true;
    for (let day = b.checkIn; day < b.checkOut; day = addDays(day, 1)) fits &&= !taken.has(day);
    assert.ok(!fits, "a waiting guest was passed over");
  }
});

test("a sudden stop loses nothing, and holds run out while the app is down", async () => {
  const hold = (await call("POST", "/api/bookings", guest(200, 2, { hold: true }))).data;
  const waiting = (await call("POST", "/api/bookings", guest(201, 1, { waitlist: true }))).data;
  const list = Promise.all(Array.from({ length: 60 }, (_, i) =>
    call("POST", "/api/bookings", guest(210 + i, 1, { guestName: `Night ${i}` })).then((r) => r.data, () => null)));
  await sleep(120);
  await kill();
  const promised = (await list).filter((b) => b !== null);
  await start("99999");
  const again = (await call("GET", `/api/bookings/${hold.id}`)).data;
  if (again.status === "held") assert.equal(again.holdExpiresAt, hold.holdExpiresAt);
  for (const booking of promised) assert.deepEqual((await call("GET", `/api/bookings/${booking.id}`)).data, booking);
  await kill();
  await sleep(Math.max(0, Date.parse(hold.holdExpiresAt) - Date.now()));
  await start();
  const { bookings } = (await call("GET", "/api/bookings")).data;
  const status = (id: string) => bookings.find((b: { id: string }) => b.id === id).status;
  assert.equal(status(hold.id), "expired");
  assert.equal(status(waiting.id), "confirmed");
  const later = (await call("POST", "/api/bookings", guest(300, 1, { hold: true }))).data;
  const seconds = (Date.parse(later.holdExpiresAt) - Date.now()) / 1000;
  assert.ok(seconds > 590 && seconds <= 600, `default hold was ${seconds}s`);
});
