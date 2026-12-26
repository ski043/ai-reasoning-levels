// Run after npm run build. Two production processes share a new database.
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { start, stop, cleanup } from "./server.mjs";
const date = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const stay = (a, b, extra = {}) => ({ guestName: "  Ada  ", checkIn: date(a), checkOut: date(b), ...extra });
let base;
async function send(path, code = 200, method = "GET", body, host = base) {
  const r = await fetch(host + path, {
    method,
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const data = await r.json();
  assert.equal(r.status, code, JSON.stringify({ path, body, data }));
  if (code >= 400) assert.ok(data.error);
  return data;
}
const create = (a, b, extra = {}, code = 201) => send("bookings", code, "POST", stay(a, b, extra));
const get = (b) => send("bookings/" + b.id);
const cancel = (b, c = 200) => send("bookings/" + b.id, c, "DELETE");
const confirm = (b, c = 200) => send("bookings/" + b.id + "/confirm", c, "POST");
const change = (b, a, z, c = 200) => send("bookings/" + b.id, c, "PATCH", stay(a, z, { totalPrice: -4 }));
try {
  base = await start();
  const other = await start();
  const { pricePerNight: price } = await send("room");
  assert.ok(price > 0);
  assert.deepEqual(await send("bookings"), { bookings: [] });
  for (const body of [
    null,
    "{",
    [],
    {},
    stay(-1, 1),
    stay(0, 31),
    stay(1, 1),
    stay(4, 2),
    stay(1, 2, { checkOut: "2027-02-29" }),
    stay(1, 2, { checkIn: "2030-2-4" }),
    stay(1, 2, { guestName: " " }),
    stay(1, 2, { guestName: "a".repeat(101) }),
    stay(1, 2, { hold: null }),
    stay(1, 2, { waitlist: 1 }),
    stay(1, 2, { hold: true, waitlist: true }),
  ]) {
    await send("bookings", 400, "POST", body);
  }
  await send("availability?from=2028-02-30&to=2028-03-03", 400);
  for (const method of ["GET", "DELETE", "PATCH", "POST"])
    await send(
      "bookings/no-such-id" + (method === "POST" ? "/confirm" : ""),
      404,
      method,
      method === "PATCH" ? stay(0, 2) : undefined,
    );
  const longRange = await send("availability?from=2024-02-28&to=2034-02-28");
  assert.equal(longRange.nights[1].date, "2024-02-29");
  assert.equal(longRange.nights.length, 3653);
  assert.equal(longRange.nights.at(-1).date, "2034-02-27");
  const a = await create(0, 2, { pricePerNight: 0, totalPrice: 0, status: "cancelled" });
  assert.equal(a.guestName, "Ada");
  assert.equal(a.totalPrice, 2 * price);
  assert.equal(a.status, "confirmed");
  assert.equal(a.holdExpiresAt, null);
  assert.deepEqual(await confirm(a), a);
  const b = await create(2, 5, { waitlist: true });
  assert.equal(b.status, "confirmed");
  const c = await create(7, 10);
  await create(1, 4, {}, 409);
  await change(b, 3, 8, 409);
  assert.deepEqual(await get(b), b);
  await change(b, 2, 33, 400);
  const moved = await change(b, 3, 7);
  assert.equal(moved.id, b.id);
  assert.equal(moved.totalPrice, 4 * price);
  const nights = (await send("availability?from=" + date(0) + "&to=" + date(11))).nights;
  assert.deepEqual(
    nights,
    Array.from({ length: 11 }, (_, i) => ({ date: date(i), available: i === 2 || i === 10 })),
  );
  for (const [stay, amount] of [
    [a, 0],
    [b, 2 * price],
    [c, 3 * price],
  ]) {
    const r = await cancel(stay);
    assert.equal(r.refundAmount, amount);
    assert.deepEqual(await cancel(stay), r);
    await confirm(stay, 409);
    await change(stay, 1, 2, 409);
  }
  const held = await create(2, 3, { hold: true });
  assert.equal(held.status, "held");
  assert.ok(Date.parse(held.holdExpiresAt) > Date.now());
  await change(held, 5, 6, 409);
  const confirmed = await confirm(held);
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.holdExpiresAt, null);
  assert.equal((await cancel(held)).refundAmount, Math.floor(price / 2));
  const x = await create(20, 25),
    y = await create(24, 26, { waitlist: true }),
    z = await create(21, 23, { waitlist: true });
  assert.equal(y.status, "waiting");
  await confirm(y, 409);
  await change(x, 23, 25);
  assert.equal((await get(y)).status, "waiting");
  assert.equal((await get(z)).status, "confirmed");
  await cancel(x);
  assert.equal((await get(y)).status, "confirmed");
  const requests = await Promise.all(
    Array.from({ length: 80 }, (_, i) =>
      fetch((i % 2 ? base : other) + "bookings", {
        method: "POST",
        body: JSON.stringify(stay(40, 41, { guestName: "Guest" + i })),
      }),
    ),
  );
  assert.equal(requests.filter((r) => r.status === 201).length, 1);
  assert.equal(requests.filter((r) => r.status === 409).length, 79);
  const contested = await create(70, 100, { guestName: "🌊".repeat(100) });
  const queued = await create(71, 75, { waitlist: true });
  await Promise.all([cancel(contested), ...Array.from({ length: 30 }, () => create(73, 74, {}, 409))]);
  assert.equal((await get(queued)).status, "confirmed");
  const released = await create(75, 78, { hold: true });
  const retry = await create(75, 78, { waitlist: true });
  assert.equal((await cancel(released)).refundAmount, 0);
  assert.equal((await get(retry)).status, "confirmed");
  const h1 = await create(50, 51, { hold: true });
  await pause(100);
  const h2 = await create(51, 52, { hold: true });
  const first = await create(50, 52, { waitlist: true }),
    second = await create(50, 51, { waitlist: true }),
    third = await create(50, 51, { waitlist: true });
  const saved = (await send("bookings")).bookings;
  await stop();
  await pause(2100);
  base = await start();
  await create(50, 51, {}, 409);
  assert.equal((await get(h1)).status, "expired");
  assert.equal((await get(h2)).holdExpiresAt, null);
  await confirm(h1, 409);
  await cancel(h2, 409);
  assert.equal((await get(first)).status, "waiting");
  assert.equal((await get(second)).status, "confirmed");
  assert.equal((await get(third)).status, "waiting");
  const after = (await send("bookings")).bookings;
  assert.deepEqual(
    after.map((b) => b.id),
    saved.map((b) => b.id),
  );
  assert.deepEqual(after.slice(0, -5), saved.slice(0, -5));
  await cancel(second);
  assert.equal((await get(first)).status, "confirmed");
  assert.equal((await cancel(third)).refundAmount, 0);
  console.log(
    "Passed validation, prices, boundary days, moves, refunds, conflicts, concurrency, queue ordering, persistence and offline expiry.",
  );
} finally {
  await cleanup();
}
