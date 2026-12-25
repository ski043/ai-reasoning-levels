// HTTP tests against the built app, exactly as the hotel runs it.
// Run `npm run build` first, then `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const built = existsSync(join(root, ".next", "BUILD_ID"));
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer();
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function launch(dataDir, holdSeconds) {
  const port = await freePort();
  const child = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, HOLD_SECONDS: String(holdSeconds), NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "ignore", "inherit"],
    detached: true,
  });
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, path, body, raw) => {
    const response = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: response.status, data };
  };
  for (let i = 0; ; i++) {
    try {
      if ((await call("GET", "/api/room")).status === 200) break;
    } catch {
      if (i > 200) throw new Error("the server did not start");
    }
    await sleep(100);
  }
  const stop = () =>
    new Promise((resolve) => {
      child.once("exit", resolve);
      process.kill(-child.pid, "SIGTERM");
    });
  return { call, stop, base };
}

test("the booking API over HTTP", { skip: built ? false : "run `npm run build` first" }, async (t) => {
  const dataDir = join(mkdtempSync(join(tmpdir(), "globe-http-")), "not-there-yet");
  let app = await launch(dataDir, 3);
  let api = app.call;

  const expectError = (result, status) => {
    assert.equal(result.status, status, JSON.stringify(result.data));
    assert.equal(typeof result.data.error, "string");
    assert.ok(result.data.error.length > 5);
    assert.deepEqual(Object.keys(result.data), ["error"]);
  };
  const book = (body) => api("POST", "/api/bookings", { guestName: "Ada Lovelace", ...body });

  try {
    await t.test("room and page", async () => {
      const { status, data } = await api("GET", "/api/room");
      assert.equal(status, 200);
      assert.ok(data.name && data.description);
      assert.ok(Number.isInteger(data.pricePerNight) && data.pricePerNight > 0);
      const page = await fetch(app.base + "/");
      assert.equal(page.status, 200);
      assert.equal(page.headers.get("x-frame-options"), null, "the page must be allowed in an iframe");
    });

    await t.test("starts empty", async () => {
      assert.deepEqual((await api("GET", "/api/bookings")).data, { bookings: [] });
      assert.ok(existsSync(join(dataDir, "bookings.db")), "data lands in DATA_DIR");
    });

    await t.test("bad requests get a clear error", async () => {
      expectError(await api("POST", "/api/bookings", "{oops", true), 400);
      expectError(await api("POST", "/api/bookings", "", true), 400);
      expectError(await api("POST", "/api/bookings", "[1]", true), 400);
      expectError(await api("POST", "/api/bookings", "x".repeat(200_000), true), 400);
      expectError(await book({ checkIn: day(-1), checkOut: day(1) }), 400);
      expectError(await book({ checkIn: day(1), checkOut: day(1) }), 400);
      expectError(await book({ checkIn: day(1), checkOut: day(32) }), 400);
      expectError(await book({ checkIn: "2030-02-30", checkOut: "2030-03-02" }), 400);
      expectError(await book({ checkIn: day(1), checkOut: day(2), hold: true, waitlist: true }), 400);
      expectError(await api("GET", "/api/availability"), 400);
      expectError(await api("GET", `/api/availability?from=${day(3)}&to=${day(1)}`), 400);
      expectError(await api("GET", "/api/bookings/nope"), 404);
      expectError(await api("DELETE", "/api/bookings/nope"), 404);
      expectError(await api("POST", "/api/bookings/nope/confirm"), 404);
      expectError(await api("PATCH", "/api/bookings/nope", { checkIn: day(1), checkOut: day(2) }), 404);
      expectError(await api("GET", "/api/nothing/here"), 404);
      expectError(await api("GET", "/api"), 404);
      expectError(await api("GET", "/api/bookings/%ZZ"), 404);
      expectError(await api("POST", "/api/bookings/%ff/confirm"), 404);
      assert.deepEqual((await api("GET", "/api/bookings")).data, { bookings: [] });
    });

    let first;
    await t.test("book, read, move, cancel", async () => {
      const made = await book({ guestName: "  Grace Hopper  ", checkIn: day(10), checkOut: day(13), totalPrice: 1 });
      assert.equal(made.status, 201);
      first = made.data;
      assert.deepEqual(Object.keys(first).sort(), ["checkIn", "checkOut", "guestName", "holdExpiresAt", "id", "refundAmount", "status", "totalPrice"]);
      assert.equal(first.guestName, "Grace Hopper");
      assert.equal(first.status, "confirmed");
      assert.equal(first.totalPrice, 3 * 24_000);
      assert.equal(first.holdExpiresAt, null);
      assert.equal(first.refundAmount, 0);
      assert.deepEqual((await api("GET", `/api/bookings/${first.id}`)).data, first);

      expectError(await book({ checkIn: day(12), checkOut: day(14) }), 409);
      const next = await book({ checkIn: day(13), checkOut: day(14) });
      assert.equal(next.status, 201, "check-out day is free for the next guest");

      const nights = (await api("GET", `/api/availability?from=${day(9)}&to=${day(15)}`)).data.nights;
      assert.deepEqual(nights.map((n) => n.date), [9, 10, 11, 12, 13, 14].map(day));
      assert.deepEqual(nights.map((n) => n.available), [true, false, false, false, false, true]);

      expectError(await api("PATCH", `/api/bookings/${first.id}`, { checkIn: day(11), checkOut: day(14) }), 409);
      expectError(await api("PATCH", `/api/bookings/${first.id}`, { checkIn: day(11) }), 400);
      expectError(await api("PATCH", `/api/bookings/${first.id}`, "not json", true), 400);
      const moved = await api("PATCH", `/api/bookings/${first.id}`, { checkIn: day(9), checkOut: day(11) });
      assert.equal(moved.status, 200);
      assert.equal(moved.data.id, first.id);
      assert.equal(moved.data.totalPrice, 2 * 24_000);

      const cancelled = await api("DELETE", `/api/bookings/${first.id}`);
      assert.equal(cancelled.status, 200);
      assert.equal(cancelled.data.status, "cancelled");
      assert.equal(cancelled.data.refundAmount, 2 * 24_000);
      assert.deepEqual((await api("DELETE", `/api/bookings/${first.id}`)).data, cancelled.data);
      expectError(await api("POST", `/api/bookings/${first.id}/confirm`), 409);
    });

    await t.test("holds, expiry and the waiting list", async () => {
      const held = (await book({ guestName: "Holder", checkIn: day(20), checkOut: day(22), hold: true })).data;
      assert.equal(held.status, "held");
      assert.match(held.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
      const kept = (await book({ guestName: "Quick", checkIn: day(25), checkOut: day(26), hold: true })).data;
      const confirmed = await api("POST", `/api/bookings/${kept.id}/confirm`);
      assert.equal(confirmed.status, 200);
      assert.equal(confirmed.data.status, "confirmed");
      assert.equal(confirmed.data.holdExpiresAt, null);
      assert.deepEqual((await api("POST", `/api/bookings/${kept.id}/confirm`)).data, confirmed.data);

      const waiting = await book({ guestName: "Patient", checkIn: day(20), checkOut: day(22), waitlist: true });
      assert.equal(waiting.status, 201);
      assert.equal(waiting.data.status, "waiting");

      await sleep(Math.max(0, Date.parse(held.holdExpiresAt) - Date.now()) + 50);
      // The first request after expiry is a newcomer: the waiting guest wins.
      expectError(await book({ checkIn: day(20), checkOut: day(22) }), 409);
      assert.equal((await api("GET", `/api/bookings/${held.id}`)).data.status, "expired");
      assert.equal((await api("GET", `/api/bookings/${waiting.data.id}`)).data.status, "confirmed");
      expectError(await api("DELETE", `/api/bookings/${held.id}`), 409);
    });

    await t.test("restart keeps everything and does not extend holds", async () => {
      const held = (await book({ guestName: "Offline", checkIn: day(40), checkOut: day(42), hold: true })).data;
      const survivor = (await book({ guestName: "Sleeper", checkIn: day(44), checkOut: day(45), hold: true })).data;
      const before = (await api("GET", "/api/bookings")).data.bookings;
      await app.stop();
      app = await launch(dataDir, 600);
      api = app.call;
      const after = (await api("GET", "/api/bookings")).data.bookings;
      assert.deepEqual(after.map((b) => b.id), before.map((b) => b.id));
      assert.equal(after.find((b) => b.id === survivor.id).holdExpiresAt ?? survivor.holdExpiresAt, survivor.holdExpiresAt);

      await app.stop();
      await sleep(Math.max(0, Date.parse(held.holdExpiresAt) - Date.now()) + 50);
      app = await launch(dataDir, 600);
      api = app.call;
      assert.equal((await api("GET", `/api/bookings/${held.id}`)).data.status, "expired");
    });

    await t.test("many guests at once", async () => {
      const rush = await Promise.all(Array.from({ length: 80 }, (_, i) => book({ guestName: `Guest ${i}`, checkIn: day(100), checkOut: day(103) })));
      assert.equal(rush.filter((r) => r.status === 201).length, 1);
      assert.equal(rush.filter((r) => r.status === 409).length, 79);

      // Overlapping stays of every shape: no night may ever be sold twice.
      await Promise.all(
        Array.from({ length: 200 }, (_, i) => {
          const from = 110 + ((i * 7) % 20);
          return book({ guestName: `Crowd ${i}`, checkIn: day(from), checkOut: day(from + 1 + (i % 4)), waitlist: i % 3 === 0, hold: i % 3 === 1 });
        }),
      );
      const all = (await api("GET", "/api/bookings")).data.bookings;
      await Promise.all(
        all.filter((b) => b.guestName.startsWith("Crowd") && b.status !== "waiting").flatMap((b, i) => [
          i % 2 ? api("DELETE", `/api/bookings/${b.id}`) : api("POST", `/api/bookings/${b.id}/confirm`),
          api("PATCH", `/api/bookings/${b.id}`, { checkIn: day(110 + (i % 20)), checkOut: day(112 + (i % 20)) }),
        ]),
      );
      const end = (await api("GET", "/api/bookings")).data.bookings;
      const taken = new Set();
      for (const b of end.filter((x) => x.status === "held" || x.status === "confirmed")) {
        for (let d = Date.parse(b.checkIn); d < Date.parse(b.checkOut); d += 86_400_000) {
          assert.ok(!taken.has(d), "a night was sold twice");
          taken.add(d);
        }
      }
    });
  } finally {
    await app.stop();
    rmSync(join(dataDir, ".."), { recursive: true, force: true });
  }
});
