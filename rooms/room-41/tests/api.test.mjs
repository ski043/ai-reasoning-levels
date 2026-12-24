// The real server, started the way the hotel starts it. Run `npm run build` first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const root = path.resolve(import.meta.dirname, "..");
const today = () => new Date().toISOString().slice(0, 10);
const day = (n) => new Date(Date.parse(today()) + n * 86_400_000).toISOString().slice(0, 10);
const freePort = () => new Promise((resolve) => {
  const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function hotel(t, { holdSeconds, dataDir = path.join(mkdtempSync(path.join(tmpdir(), "lantern-")), "new", "folder") } = {}) {
  const port = await freePort();
  const app = { dataDir };
  app.start = async () => {
    const env = { ...process.env, PORT: String(port), DATA_DIR: dataDir };
    if (holdSeconds !== undefined) env.HOLD_SECONDS = String(holdSeconds); else delete env.HOLD_SECONDS;
    app.child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    app.log = "";
    for (const out of [app.child.stdout, app.child.stderr]) out.on("data", (d) => (app.log += d));
    for (let i = 0; i < 200; i++) {
      try { await fetch(`http://localhost:${port}/api/room`); return; } catch { await sleep(50); }
    }
    throw new Error(`server did not start:\n${app.log}`);
  };
  app.kill = (signal = "SIGKILL") => new Promise((done) => {
    if (app.child.exitCode !== null || app.child.signalCode) return done();
    app.child.once("exit", done); app.child.kill(signal);
  });
  app.raw = async (method, url, body, headers = {}) => {
    const res = await fetch(`http://localhost:${port}${url}`, { method, body, headers });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch {}
    if ([400, 404, 409].includes(res.status)) {
      assert.deepEqual(Object.keys(json ?? {}), ["error"], `${method} ${url} → ${res.status} ${text.slice(0, 80)}`);
      assert.ok(json.error.length > 5);
    }
    return { status: res.status, body: json, headers: res.headers };
  };
  app.call = (method, url, data) => app.raw(method, url, data === undefined ? undefined : JSON.stringify(data), data === undefined ? {} : { "Content-Type": "application/json" });
  app.post = (from, to, extra = {}) => app.call("POST", "/api/bookings", { guestName: "Guest", checkIn: day(from), checkOut: day(to), ...extra });
  app.status = async (id) => (await app.call("GET", `/api/bookings/${id}`)).body.status;
  t.after(async () => { await app.kill(); rmSync(dataDir, { recursive: true, force: true }); });
  await app.start();
  return app;
}

describe("booking API", { concurrency: 5 }, () => {
  test("formats, errors and edge cases", async (t) => {
    const app = await hotel(t);
    assert.ok(existsSync(path.join(app.dataDir, "bookings.db")), "DATA_DIR is created");
    const room = await app.call("GET", "/api/room");
    assert.equal(room.status, 200);
    assert.deepEqual(Object.keys(room.body), ["name", "description", "pricePerNight"]);
    const { pricePerNight } = room.body;
    assert.ok(Number.isInteger(pricePerNight) && pricePerNight > 0);
    assert.deepEqual((await app.call("GET", "/api/bookings")).body, { bookings: [] });

    const made = await app.call("POST", "/api/bookings", { guestName: "  Ada Lovelace ", checkIn: day(10), checkOut: day(13), totalPrice: 1, pricePerNight: 1, status: "cancelled", id: "x" });
    assert.equal(made.status, 201);
    const { id, ...rest } = made.body;
    assert.notEqual(id, "x");
    assert.deepEqual(rest, { guestName: "Ada Lovelace", checkIn: day(10), checkOut: day(13), totalPrice: 3 * pricePerNight, status: "confirmed", holdExpiresAt: null, refundAmount: 0 });
    assert.deepEqual((await app.call("GET", `/api/bookings/${id}`)).body, made.body);

    const nights = await app.call("GET", `/api/availability?from=${day(9)}&to=${day(14)}`);
    assert.deepEqual(nights.body, { nights: [9, 10, 11, 12, 13].map((n) => ({ date: day(n), available: n === 9 || n === 13 })) });

    const ok = { guestName: "Ada", checkIn: day(40), checkOut: day(41) };
    for (const patch of [
      { guestName: undefined }, { guestName: "" }, { guestName: "   " }, { guestName: 7 }, { guestName: null }, { guestName: "x".repeat(101) },
      { checkIn: undefined }, { checkOut: undefined }, { checkIn: null }, { checkIn: 20270301 }, { checkIn: "2027-02-30" }, { checkIn: "2027-13-01" },
      { checkIn: "2027-3-1" }, { checkIn: `${day(40)}T00:00:00Z` }, { checkIn: ` ${day(40)}` }, { checkOut: "tomorrow" }, { checkIn: "2027-02-29", checkOut: "2027-03-02" },
      { checkIn: day(-1), checkOut: day(1) }, { checkOut: day(40) }, { checkOut: day(39) }, { checkOut: day(71) },
      { hold: true, waitlist: true }, { hold: "true" }, { waitlist: 1 }, { hold: null },
    ]) assert.equal((await app.call("POST", "/api/bookings", { ...ok, ...patch })).status, 400, JSON.stringify(patch));
    for (const body of ["", "{", "null", "[]", '"x"', "7", "x".repeat(70_000)]) {
      assert.equal((await app.raw("POST", "/api/bookings", body)).status, 400, body.slice(0, 9));
      assert.equal((await app.raw("PATCH", `/api/bookings/${id}`, body)).status, 400, body.slice(0, 9));
    }
    for (const patch of [{}, { checkIn: day(20) }, { checkOut: day(20) }, { checkIn: day(-2), checkOut: day(2) }, { checkIn: day(20), checkOut: day(51) }]) {
      assert.equal((await app.call("PATCH", `/api/bookings/${id}`, patch)).status, 400);
    }
    for (const query of ["", `?from=${day(1)}`, `?to=${day(1)}`, "?from=a&to=b", `?from=${day(2)}&to=${day(1)}`, `?from=2027-02-30&to=2027-03-02`]) {
      assert.equal((await app.call("GET", `/api/availability${query}`)).status, 400, query);
    }
    assert.deepEqual((await app.call("GET", `/api/bookings/${id}`)).body, made.body, "refused requests change nothing");
    for (const bad of ["%", "50%", "%zz", "%E0%A4%A", "%25", "..%2f"]) {
      assert.equal((await app.call("GET", `/api/bookings/${bad}`)).status, 404, bad);
      assert.equal((await app.call("POST", `/api/bookings/${bad}/confirm`)).status, 404, bad);
    }
    for (const [method, url, body] of [["GET", "/api/bookings/nope"], ["DELETE", "/api/bookings/nope"], ["POST", "/api/bookings/nope/confirm"], ["PATCH", "/api/bookings/nope", ok], ["GET", "/api/nope"], ["GET", "/api/bookings/a/b/c"]]) {
      assert.equal((await app.call(method, url, body)).status, 404, `${method} ${url}`);
    }
    for (const guestName of ["x".repeat(100), "🐋".repeat(100), " ".repeat(50) + "é".repeat(100), "Robert'); DROP TABLE bookings;--", "名前"]) {
      const b = await app.call("POST", "/api/bookings", { ...ok, guestName });
      assert.equal(b.status, 201, guestName);
      assert.equal(b.body.guestName, guestName.trim());
      await app.call("DELETE", `/api/bookings/${b.body.id}`);
    }
    assert.equal((await app.post(40, 70)).status, 201, "30 nights");
    assert.equal((await app.post(0, 1)).status, 201, "today");
    assert.equal((await app.raw("OPTIONS", "/api/bookings")).headers.get("access-control-allow-origin"), "*");
    const listed = (await app.call("GET", "/api/bookings")).body.bookings;
    assert.equal(listed.length, 8);
    assert.equal(listed[0].id, id);
  });

  test("hold, confirm, move, cancel, waiting list", async (t) => {
    const app = await hotel(t);
    const before = Date.now();
    const held = (await app.post(20, 22, { hold: true })).body;
    assert.equal(held.status, "held");
    assert.match(held.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.ok(Math.abs(Date.parse(held.holdExpiresAt) - before - 600_000) < 3000, "600 seconds by default");
    assert.equal((await app.post(21, 23)).status, 409);
    const waiting = await app.post(21, 23, { waitlist: true });
    assert.deepEqual([waiting.status, waiting.body.status, waiting.body.holdExpiresAt], [201, "waiting", null]);
    assert.equal((await app.call("POST", `/api/bookings/${waiting.body.id}/confirm`)).status, 409);
    assert.equal((await app.call("PATCH", `/api/bookings/${held.id}`, { checkIn: day(30), checkOut: day(31) })).status, 409);
    const confirmed = await app.call("POST", `/api/bookings/${held.id}/confirm`);
    assert.deepEqual(confirmed.body, { ...held, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual((await app.call("POST", `/api/bookings/${held.id}/confirm`)).body, confirmed.body);
    const moved = await app.call("PATCH", `/api/bookings/${held.id}`, { checkIn: day(18), checkOut: day(21) });
    assert.deepEqual(moved.body, { ...confirmed.body, checkIn: day(18), checkOut: day(21), totalPrice: (held.totalPrice / 2) * 3 });
    assert.equal(await app.status(waiting.body.id), "confirmed");
    const cancelled = await app.call("DELETE", `/api/bookings/${held.id}`);
    assert.deepEqual(cancelled.body, { ...moved.body, status: "cancelled", refundAmount: moved.body.totalPrice });
    assert.deepEqual((await app.call("DELETE", `/api/bookings/${held.id}`)).body, cancelled.body);
    assert.equal((await app.call("POST", `/api/bookings/${held.id}/confirm`)).status, 409);
  });

  test("many guests want the same nights at once", async (t) => {
    const app = await hotel(t);
    const race = await Promise.all(Array.from({ length: 120 }, (_, i) => app.post(5 + (i % 3), 8 + (i % 3), i % 2 ? {} : { hold: true })));
    assert.deepEqual([race.filter((r) => r.status === 201).length, race.filter((r) => r.status === 409).length], [1, 119]);
    const winner = race.find((r) => r.status === 201).body;
    const queue = await Promise.all(Array.from({ length: 80 }, () => app.post(5, 10, { waitlist: true })));
    assert.ok(queue.every((r) => r.status === 201));
    // Cancel while new guests hammer the same nights: only the first in the queue may get them.
    const [, ...grabs] = await Promise.all([app.call("DELETE", `/api/bookings/${winner.id}`), ...Array.from({ length: 60 }, () => app.post(5, 6))]);
    const all = (await app.call("GET", "/api/bookings")).body.bookings;
    const took = grabs.filter((g) => g.status === 201);
    const active = all.filter((b) => b.status === "confirmed" || b.status === "held");
    if (winner.checkIn === day(5)) assert.equal(took.length, 0);
    assert.equal(active.length, 1);
    if (!took.length) assert.equal(active[0].id, all.find((b) => b.guestName === "Guest" && b.checkOut === day(10)).id);
    assert.equal(all.length, 81 + took.length);
    assert.equal(new Set(all.map((b) => b.id)).size, all.length);
  });

  test("holds run out on time, also while the app is off", async (t) => {
    const app = await hotel(t, { holdSeconds: 2 });
    const a = (await app.post(5, 6, { hold: true })).body;
    const w1 = (await app.post(5, 7, { waitlist: true })).body;
    assert.equal(w1.status, "waiting");
    await sleep(Date.parse(a.holdExpiresAt) - Date.now() + 5);
    assert.equal(await app.status(w1.id), "confirmed");
    assert.equal(await app.status(a.id), "expired");
    const b = (await app.post(10, 11, { hold: true })).body;
    await sleep(300);
    const c = (await app.post(11, 12, { hold: true })).body;
    const both = (await app.post(10, 12, { waitlist: true })).body, one = (await app.post(10, 11, { waitlist: true })).body;
    await app.kill("SIGKILL");
    await sleep(Math.max(0, Date.parse(c.holdExpiresAt) - Date.now() + 50));
    await app.start();
    assert.deepEqual(await Promise.all([b, c, both, one].map((x) => app.status(x.id))), ["expired", "expired", "waiting", "confirmed"]);
  });

  test("nothing acknowledged is lost when the power goes out", async (t) => {
    const app = await hotel(t);
    const saved = [];
    let stop = false;
    const guests = Array.from({ length: 12 }, async (_, g) => {
      for (let i = 0; !stop; i++) {
        try {
          const r = await app.post(1 + g * 30 + i, 2 + g * 30 + i, i % 3 === 1 ? { hold: true } : i % 3 === 2 ? { waitlist: true } : {});
          if (r.status === 201) saved.push(r.body);
        } catch { return; }
        if (i > 27) return;
      }
    });
    await sleep(700);
    await app.kill("SIGKILL");
    stop = true;
    await Promise.all(guests);
    assert.ok(saved.length > 20, `only ${saved.length} saved`);
    await app.start();
    const after = new Map((await app.call("GET", "/api/bookings")).body.bookings.map((b) => [b.id, b]));
    for (const b of saved) assert.deepEqual(after.get(b.id), b);
  });
});
