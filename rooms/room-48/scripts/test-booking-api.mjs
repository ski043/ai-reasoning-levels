import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PORT = 3488;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "room48-test-"));

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

async function req(method, urlPath, body) {
  const opts = {
    method,
    headers: {},
  };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${urlPath}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response (${res.status}) from ${method} ${urlPath}: ${text.slice(0, 200)}`);
  }
  return { status: res.status, json };
}

function startServer(envExtra = {}) {
  const child = spawn("npm", ["start"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      HOLD_SECONDS: "2",
      ...envExtra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return child;
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/room`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(200);
  }
  throw new Error("Server did not start in time");
}

async function stopServer(child) {
  if (!child || child.killed) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {}
      resolve();
    }, 5000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function assertBookingShape(b) {
  const keys = Object.keys(b).sort();
  assert.deepEqual(keys, [
    "checkIn",
    "checkOut",
    "guestName",
    "holdExpiresAt",
    "id",
    "refundAmount",
    "status",
    "totalPrice",
  ]);
  assert.equal(typeof b.id, "string");
  assert.ok(b.id.length > 0);
  assert.equal(typeof b.guestName, "string");
  assert.equal(typeof b.totalPrice, "number");
  assert.equal(Number.isInteger(b.totalPrice), true);
  assert.equal(typeof b.refundAmount, "number");
  assert.equal(Number.isInteger(b.refundAmount), true);
  if (b.status === "held") {
    assert.equal(typeof b.holdExpiresAt, "string");
    assert.ok(!Number.isNaN(Date.parse(b.holdExpiresAt)));
  } else {
    assert.equal(b.holdExpiresAt, null);
  }
}

async function runTests() {
  let server = startServer({ HOLD_SECONDS: "2" });
  let serverLogs = "";
  server.stderr.on("data", (d) => {
    serverLogs += d.toString();
  });

  try {
    await waitForServer();
    console.log("1. Testing GET /api/room & empty initial state...");
    const roomRes = await req("GET", "/api/room");
    assert.equal(roomRes.status, 200);
    assert.equal(typeof roomRes.json.name, "string");
    assert.equal(typeof roomRes.json.description, "string");
    assert.ok(Number.isInteger(roomRes.json.pricePerNight) && roomRes.json.pricePerNight > 0);
    const price = roomRes.json.pricePerNight;

    const emptyList = await req("GET", "/api/bookings");
    assert.equal(emptyList.status, 200);
    assert.deepEqual(emptyList.json, { bookings: [] });

    const today = todayUtc();
    const d1 = addDays(today, 10);
    const d4 = addDays(today, 13);
    const d6 = addDays(today, 15);

    console.log("2. Testing validation & error responses (400 / 404)...");
    // Malformed JSON
    assert.equal((await req("POST", "/api/bookings", "{bad json")).status, 400);
    // Missing/empty/too long guestName
    assert.equal((await req("POST", "/api/bookings", { guestName: "   ", checkIn: d1, checkOut: d4 })).status, 400);
    assert.equal(
      (await req("POST", "/api/bookings", { guestName: "x".repeat(101), checkIn: d1, checkOut: d4 })).status,
      400,
    );
    // Invalid calendar dates
    assert.equal(
      (await req("POST", "/api/bookings", { guestName: "Ada", checkIn: "2027-02-29", checkOut: "2027-03-02" })).status,
      400,
    );
    assert.equal(
      (await req("POST", "/api/bookings", { guestName: "Ada", checkIn: "2027-04-31", checkOut: "2027-05-02" })).status,
      400,
    );
    // Past checkIn
    assert.equal(
      (await req("POST", "/api/bookings", { guestName: "Ada", checkIn: addDays(today, -1), checkOut: today })).status,
      400,
    );
    // 0 nights & 31 nights
    assert.equal((await req("POST", "/api/bookings", { guestName: "Ada", checkIn: d1, checkOut: d1 })).status, 400);
    assert.equal(
      (await req("POST", "/api/bookings", { guestName: "Ada", checkIn: d1, checkOut: addDays(d1, 31) })).status,
      400,
    );
    // Both hold & waitlist true
    const bothRes = await req("POST", "/api/bookings", {
      guestName: "Ada",
      checkIn: d1,
      checkOut: d4,
      hold: true,
      waitlist: true,
    });
    assert.equal(bothRes.status, 400);
    assert.equal(typeof bothRes.json.error, "string");
    // Non-boolean hold
    assert.equal(
      (await req("POST", "/api/bookings", { guestName: "Ada", checkIn: d1, checkOut: d4, hold: "yes" })).status,
      400,
    );
    // Availability bad queries
    assert.equal((await req("GET", `/api/availability?from=${d4}&to=${d1}`)).status, 400);
    assert.equal((await req("GET", `/api/availability?from=2027-02-29&to=2027-03-01`)).status, 400);
    // Unknown id
    assert.equal((await req("GET", "/api/bookings/nonexistent")).status, 404);
    assert.equal((await req("POST", "/api/bookings/nonexistent/confirm")).status, 404);
    assert.equal((await req("PATCH", "/api/bookings/nonexistent", { checkIn: d1, checkOut: d4 })).status, 404);
    assert.equal((await req("DELETE", "/api/bookings/nonexistent")).status, 404);

    console.log("3. Testing confirmed booking, back-to-back check-out day free, price immutability...");
    const b1Res = await req("POST", "/api/bookings", {
      guestName: "  Ada Lovelace  ",
      checkIn: d1,
      checkOut: d4,
      totalPrice: 1, // Must be ignored by hotel!
      pricePerNight: 1,
    });
    assert.equal(b1Res.status, 201);
    assertBookingShape(b1Res.json);
    assert.equal(b1Res.json.guestName, "Ada Lovelace");
    assert.equal(b1Res.json.status, "confirmed");
    assert.equal(b1Res.json.totalPrice, 3 * price);
    assert.equal(b1Res.json.refundAmount, 0);

    // Availability check
    const avRes = await req("GET", `/api/availability?from=${d1}&to=${d6}`);
    assert.equal(avRes.status, 200);
    assert.deepEqual(avRes.json.nights, [
      { date: d1, available: false },
      { date: addDays(d1, 1), available: false },
      { date: addDays(d1, 2), available: false },
      { date: d4, available: true },
      { date: addDays(d4, 1), available: true },
    ]);

    // Overlapping night rejected with 409
    const conflictRes = await req("POST", "/api/bookings", {
      guestName: "Grace Hopper",
      checkIn: addDays(d1, 2),
      checkOut: d6,
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(typeof conflictRes.json.error, "string");

    // Check-out day (d4) is FREE for next guest!
    // Also test waitlist: true when available creates CONFIRMED!
    const b2Res = await req("POST", "/api/bookings", {
      guestName: "Grace Hopper",
      checkIn: d4,
      checkOut: d6,
      waitlist: true,
    });
    assert.equal(b2Res.status, 201);
    assert.equal(b2Res.json.status, "confirmed");
    assert.equal(b2Res.json.totalPrice, 2 * price);

    console.log("4. Testing move (PATCH) with self-overlap & waitlist promotion...");
    // Join waitlist for d1..d1+1 (taken by Ada)
    const wMoveRes = await req("POST", "/api/bookings", {
      guestName: "Waiter For Move",
      checkIn: d1,
      checkOut: addDays(d1, 1),
      waitlist: true,
    });
    assert.equal(wMoveRes.status, 201);
    assert.equal(wMoveRes.json.status, "waiting");

    // Try moving Ada to overlap Grace (409, Ada unchanged!)
    const badMove = await req("PATCH", `/api/bookings/${b1Res.json.id}`, {
      checkIn: addDays(d1, 1),
      checkOut: addDays(d4, 1),
    });
    assert.equal(badMove.status, 409);
    assert.equal((await req("GET", `/api/bookings/${b1Res.json.id}`)).json.checkIn, d1);

    // Move Ada from d1..d4 to d1+1..d4 (overlaps own old nights, frees d1!)
    const okMove = await req("PATCH", `/api/bookings/${b1Res.json.id}`, {
      checkIn: addDays(d1, 1),
      checkOut: d4,
    });
    assert.equal(okMove.status, 200);
    assert.equal(okMove.json.id, b1Res.json.id);
    assert.equal(okMove.json.totalPrice, 2 * price);

    // Waiter For Move MUST be promoted immediately because d1 became free!
    const wMoveAfter = await req("GET", `/api/bookings/${wMoveRes.json.id}`);
    assert.equal(wMoveAfter.json.status, "confirmed");

    console.log("5. Testing cancellation refund tiers (0/1, 2..6, 7+ days) & idempotency...");
    const refundCases = [
      { offset: 0, nights: 1, expectedRefund: 0 },
      { offset: 1, nights: 1, expectedRefund: 0 },
      { offset: 2, nights: 1, expectedRefund: Math.floor(price / 2) },
      { offset: 6, nights: 1, expectedRefund: Math.floor(price / 2) },
      { offset: 7, nights: 1, expectedRefund: price },
    ];
    for (const rc of refundCases) {
      const ci = addDays(today, rc.offset);
      const co = addDays(ci, rc.nights);
      const created = await req("POST", "/api/bookings", {
        guestName: `Refund Test ${rc.offset}`,
        checkIn: ci,
        checkOut: co,
      });
      assert.equal(created.status, 201);
      const del1 = await req("DELETE", `/api/bookings/${created.json.id}`);
      assert.equal(del1.status, 200);
      assert.equal(del1.json.status, "cancelled");
      assert.equal(del1.json.refundAmount, rc.expectedRefund);
      // Idempotent second DELETE
      const del2 = await req("DELETE", `/api/bookings/${created.json.id}`);
      assert.equal(del2.status, 200);
      assert.deepEqual(del2.json, del1.json);
    }

    console.log("6. Testing Hold confirmation & idempotency...");
    const hStart = addDays(today, 30);
    const hEnd = addDays(today, 32);
    const heldRes = await req("POST", "/api/bookings", {
      guestName: "Nikola Tesla",
      checkIn: hStart,
      checkOut: hEnd,
      hold: true,
    });
    assert.equal(heldRes.status, 201);
    assert.equal(heldRes.json.status, "held");
    assert.ok(heldRes.json.holdExpiresAt);
    // Cannot PATCH a held booking
    assert.equal(
      (await req("PATCH", `/api/bookings/${heldRes.json.id}`, { checkIn: hStart, checkOut: hEnd })).status,
      409,
    );
    const conf1 = await req("POST", `/api/bookings/${heldRes.json.id}/confirm`);
    assert.equal(conf1.status, 200);
    assert.equal(conf1.json.status, "confirmed");
    assert.equal(conf1.json.holdExpiresAt, null);
    // Idempotent confirm
    const conf2 = await req("POST", `/api/bookings/${heldRes.json.id}/confirm`);
    assert.equal(conf2.status, 200);
    assert.deepEqual(conf2.json, conf1.json);

    console.log("7. Testing CRITICAL multi-hold exact chronological expiry + waitlist replay...");
    const m1 = addDays(today, 50);
    const m3 = addDays(today, 52);
    const m5 = addDays(today, 54);
    // H1 takes m1..m3 (expires at T0 + 2s)
    const H1 = await req("POST", "/api/bookings", { guestName: "Hold 1", checkIn: m1, checkOut: m3, hold: true });
    assert.equal(H1.status, 201);
    await sleep(550);
    // H2 takes m3..m5 (expires at T0 + 2.55s)
    const H2 = await req("POST", "/api/bookings", { guestName: "Hold 2", checkIn: m3, checkOut: m5, hold: true });
    assert.equal(H2.status, 201);
    // W1 (OLDER waiter) wants m1..m5
    const W1 = await req("POST", "/api/bookings", { guestName: "Waiter 1 Full", checkIn: m1, checkOut: m5, waitlist: true });
    assert.equal(W1.json.status, "waiting");
    // W2 (NEWER waiter) wants m1..m3
    const W2 = await req("POST", "/api/bookings", { guestName: "Waiter 2 FirstHalf", checkIn: m1, checkOut: m3, waitlist: true });
    assert.equal(W2.json.status, "waiting");

    // Wait with ZERO requests until BOTH H1 and H2 have expired!
    await sleep(2400);

    const h1Check = await req("GET", `/api/bookings/${H1.json.id}`);
    const h2Check = await req("GET", `/api/bookings/${H2.json.id}`);
    const w1Check = await req("GET", `/api/bookings/${W1.json.id}`);
    const w2Check = await req("GET", `/api/bookings/${W2.json.id}`);

    assert.equal(h1Check.json.status, "expired");
    assert.equal(h1Check.json.holdExpiresAt, null);
    assert.equal(h2Check.json.status, "expired");
    assert.equal(w2Check.json.status, "confirmed", "W2 must win m1..m3 at H1's exact holdExpiresAt!");
    assert.equal(w1Check.json.status, "waiting", "W1 could not fit when H1 expired because H2 still held m3..m5!");

    // Expired hold cannot be confirmed or cancelled (409)
    assert.equal((await req("POST", `/api/bookings/${H1.json.id}/confirm`)).status, 409);
    assert.equal((await req("DELETE", `/api/bookings/${H1.json.id}`)).status, 409);

    console.log("8. Testing high-concurrency race conditions (25 simultaneous requests for same dates)...");
    const cStart = addDays(today, 70);
    const cEnd = addDays(today, 73);
    const raceResults = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        req("POST", "/api/bookings", {
          guestName: `Concurrent Guest ${i}`,
          checkIn: cStart,
          checkOut: cEnd,
        }),
      ),
    );
    const winners = raceResults.filter((r) => r.status === 201);
    const conflicts = raceResults.filter((r) => r.status === 409);
    assert.equal(winners.length, 1, `Expected exactly 1 winner, got ${winners.length}`);
    assert.equal(conflicts.length, 24, `Expected 24 conflicts, got ${conflicts.length}`);

    console.log("9. Testing restart persistence & offline hold expiration while server is stopped...");
    const pStart = addDays(today, 90);
    const pEnd = addDays(today, 92);
    const offlineHold = await req("POST", "/api/bookings", {
      guestName: "Offline Hold",
      checkIn: pStart,
      checkOut: pEnd,
      hold: true,
    });
    const offlineWaiter = await req("POST", "/api/bookings", {
      guestName: "Offline Waiter",
      checkIn: pStart,
      checkOut: pEnd,
      waitlist: true,
    });
    assert.equal(offlineHold.json.status, "held");
    assert.equal(offlineWaiter.json.status, "waiting");

    const countBeforeRestart = (await req("GET", "/api/bookings")).json.bookings.length;

    await stopServer(server);
    // Let the hold expire while the app is NOT running!
    await sleep(2300);

    server = startServer({ HOLD_SECONDS: "600" });
    await waitForServer();

    const afterRestartList = (await req("GET", "/api/bookings")).json.bookings;
    assert.equal(afterRestartList.length, countBeforeRestart, "All bookings must persist across restart!");

    const holdAfter = afterRestartList.find((b) => b.id === offlineHold.json.id);
    const waiterAfter = afterRestartList.find((b) => b.id === offlineWaiter.json.id);
    assert.equal(holdAfter.status, "expired", "Hold must expire even while server was offline!");
    assert.equal(waiterAfter.status, "confirmed", "Waiter must be promoted when hold expired offline!");

    // Check oldest-first order preserved
    assert.equal(afterRestartList[0].id, b1Res.json.id);
    assert.equal(afterRestartList[1].id, b2Res.json.id);

    console.log("\nALL BOOKING API SPEC TESTS PASSED 100%!");
  } catch (err) {
    console.error("TEST FAILED:", err);
    if (serverLogs) console.error("Server stderr:\n", serverLogs);
    process.exitCode = 1;
  } finally {
    await stopServer(server);
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
}

runTests();
