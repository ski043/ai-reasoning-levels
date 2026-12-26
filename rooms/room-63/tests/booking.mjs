// Run "node tests/booking.mjs" after "npm run build". All requests go to an
// isolated production server. No existing booking data or running app is used.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { dir, start, stopAll, logs } from "./server.mjs";

let base;
async function request(method, path, expected, input, endpoint = base) {
  const response = await fetch(endpoint + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof input === "string" ? input : JSON.stringify(input),
  });
  const result = await response.json();
  assert.ok(
    [expected].flat().includes(response.status),
    `${method} ${path} returned ${response.status}: ${JSON.stringify(result)}`,
  );
  if (response.status >= 400) {
    assert.deepEqual(Object.keys(result), ["error"]);
    assert.ok(typeof result.error === "string" && result.error.trim());
  }
  return result;
}

const midnight = Date.parse(new Date().toISOString().slice(0, 10));
const date = (day) => new Date(midnight + day * 86400000).toISOString().slice(0, 10);
const dates = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
const stay = (a, b, extra = {}) => ({ guestName: "Ada", ...dates(a, b), ...extra });
const create = (input, expected = 201) => request("POST", "/bookings", expected, input);
const get = (id, expected = 200) => request("GET", "/bookings/" + id, expected);
const confirm = (id, expected = 200) => request("POST", `/bookings/${id}/confirm`, expected);
const cancel = (id, expected = 200) => request("DELETE", "/bookings/" + id, expected);
const move = (id, data, expected = 200) => request("PATCH", "/bookings/" + id, expected, data);
const list = async () => (await request("GET", "/bookings", 200)).bookings;
const search = (a, b, expected = 200) => request("GET", `/availability?from=${date(a)}&to=${date(b)}`, expected);

try {
  base = await start(3);
  const { name, description, pricePerNight: price } = await request("GET", "/room", 200);
  assert.ok(name && description && Number.isInteger(price) && price > 0);
  assert.deepEqual(await list(), []);
  await get("unknown", 404);
  await cancel("unknown", 404);
  await confirm("unknown", 404);
  await move("unknown", dates(1, 2), 404);
  await request("GET", "/availability", 400);
  await request("GET", "/availability?from=2027-02-29&to=2027-03-04", 400);
  await search(4, 2, 400);
  for (const input of [
    "{broken",
    null,
    [],
    {},
    stay(-1, 1),
    stay(0, 31),
    stay(4, 4),
    stay(4, 3),
    ...["", "   ", 13, " ".padEnd(102, "x")].map((guestName) => stay(0, 1, { guestName })),
    ...["2099-02-29", "2099-04-31", "2099-1-20", "2099-01-15T00:00:00Z", 1].map((checkIn) => ({
      guestName: "Ada",
      checkIn,
      checkOut: "2099-05-01",
    })),
    stay(1, 2, { hold: 1 }),
    stay(1, 2, { waitlist: null }),
    stay(1, 2, { hold: true, waitlist: true }),
  ])
    await create(input, 400);
  assert.deepEqual(await list(), []);

  for (const day of [0, 1, 2, 6, 7]) {
    const booked = await create(
      stay(day, day + 1, {
        guestName: "  Ada  ",
        totalPrice: 1,
        pricePerNight: 2,
        refundAmount: 3,
        status: "held",
      }),
    );
    assert.deepEqual(booked, {
      id: booked.id,
      ...stay(day, day + 1),
      status: "confirmed",
      totalPrice: price,
      refundAmount: 0,
      holdExpiresAt: null,
    });
    const cancelled = await cancel(booked.id);
    assert.equal(cancelled.refundAmount, day < 2 ? 0 : day < 7 ? Math.floor(price / 2) : price);
    assert.deepEqual(await cancel(booked.id), cancelled);
    await confirm(booked.id, 409);
    await move(booked.id, dates(2, 3), 409);
  }
  const first = await create(stay(10, 40, { guestName: "A".repeat(100), waitlist: true }));
  assert.equal(first.totalPrice, price * 30);
  assert.equal(first.status, "confirmed");
  const held = await create(stay(40, 43, { hold: true }));
  assert.equal(held.status, "held");
  assert.ok(Date.parse(held.holdExpiresAt) > Date.now());
  await move(held.id, dates(40, 42), 409);
  const confirmed = await confirm(held.id);
  assert.deepEqual(confirmed, { ...held, status: "confirmed", holdExpiresAt: null });
  assert.deepEqual(await confirm(held.id), confirmed);
  await create(stay(42, 44), 409);
  await create(stay(42, 44, { hold: true }), 409);
  assert.deepEqual(
    (await search(39, 45)).nights,
    [39, 40, 41, 42, 43, 44].map((day) => ({ date: date(day), available: day >= 43 })),
  );

  const broad = await create(stay(39, 41, { waitlist: true }));
  const narrow = await create(stay(40, 41, { waitlist: true }));
  const later = await create(stay(40, 41, { waitlist: true }));
  await confirm(broad.id, 409);
  await move(broad.id, dates(12, 13), 409);
  await move(held.id, { checkIn: date(39) }, 400);
  await move(held.id, dates(40, 71), 400);
  await move(held.id, dates(39, 42), 409);
  assert.deepEqual(await get(held.id), confirmed);
  assert.deepEqual(await move(held.id, { ...dates(41, 45), totalPrice: 0, guestName: "Other" }), {
    ...confirmed,
    ...dates(41, 45),
    totalPrice: 4 * price,
  });
  assert.equal((await get(broad.id)).status, "waiting");
  assert.equal((await get(narrow.id)).status, "confirmed");
  assert.equal((await get(later.id)).status, "waiting");
  assert.equal((await cancel(later.id)).refundAmount, 0);
  await cancel(first.id);
  await cancel(narrow.id);
  assert.equal((await get(broad.id)).status, "confirmed");
  const release = await create(stay(46, 47, { hold: true }));
  const queued = await create(stay(46, 47, { waitlist: true }));
  assert.equal((await cancel(release.id)).refundAmount, 0);
  assert.equal((await get(queued.id)).status, "confirmed");

  // Race writers in two independent Next.js processes sharing the same database.
  const peer = await start(3);
  const attempts = await Promise.all(
    Array.from({ length: 40 }, (_, index) =>
      request("POST", "/bookings", [201, 409], stay(50, 54, { guestName: "G" + index }), index % 2 ? peer : base),
    ),
  );
  assert.equal(attempts.filter((b) => b.status === "confirmed").length, 1);
  assert.equal(attempts.filter((b) => b.error).length, 39);
  const before = await list();
  assert.equal(new Set(before.map((b) => b.id)).size, before.length);

  // An older two-night request must be skipped on the first expiration, even
  // if both deadlines pass while the servers are down.
  const a = await create(stay(60, 61, { hold: true }));
  await sleep(75);
  const b = await create(stay(61, 62, { hold: true }));
  const both = await create(stay(60, 62, { waitlist: true }));
  const early = await create(stay(60, 61, { waitlist: true }));
  const late = await create(stay(61, 62, { waitlist: true }));
  assert.deepEqual(await list(), [...before, a, b, both, early, late]);
  assert.ok(Date.now() < Date.parse(a.holdExpiresAt));
  await stopAll();
  await sleep(Date.parse(b.holdExpiresAt) - Date.now() + 25);
  base = await start(600);
  await create(stay(60, 61), 409);
  assert.deepEqual(await list(), [
    ...before,
    ...[a, b].map((item) => ({ ...item, status: "expired", holdExpiresAt: null })),
    both,
    ...[early, late].map((item) => ({ ...item, status: "confirmed" })),
  ]);
  await confirm(a.id, 409);
  await cancel(a.id, 409);
  await cancel(early.id);
  assert.equal((await get(both.id)).status, "waiting");
  await cancel(late.id);
  assert.equal((await get(both.id)).status, "confirmed");

  const shortServer = await start(0.75);
  const blocking = await request("POST", "/bookings", 201, stay(80, 82, { hold: true }), shortServer);
  const waiting = await create(stay(80, 82, { waitlist: true }));
  await sleep(Date.parse(blocking.holdExpiresAt) - Date.now() + 20);
  await confirm(blocking.id, 409);
  assert.equal((await get(waiting.id)).status, "confirmed");

  const survives = await create(stay(90, 92, { hold: true }));
  await stopAll();
  base = await start(1);
  assert.deepEqual(await get(survives.id), survives);
  await create(stay(90, 91), 409);
  assert.equal((await confirm(survives.id)).status, "confirmed");

  console.log("Booking API passed validation, pricing, moves, refunds, waitlists, concurrency and restart tests.");
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await stopAll();
  await rm(dir, { recursive: true, force: true });
}
