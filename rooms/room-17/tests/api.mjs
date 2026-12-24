import assert from "node:assert/strict";
const base = process.env.BASE;
assert.ok(
  base && process.env.TEST_EMPTY_DB === "yes",
  "Use a fresh test server with HOLD_SECONDS=2, set BASE and TEST_EMPTY_DB=yes",
);
const date = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const stay = (a, b, fields = {}) => ({
  guestName: "  Ada  ",
  checkIn: date(a),
  checkOut: date(b),
  ...fields,
});
const req = async (method, path, body, expected = 200) => {
  const res = await fetch(base + "/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (expected) assert.equal(res.status, expected, JSON.stringify(data));
  if (!res.ok) assert.ok(data.error);
  return data;
};
const get = (id = "") => req("GET", "bookings" + (id ? "/" + id : ""));
const post = (body, status = 201) => req("POST", "bookings", body, status);
const cancel = (id, status) => req("DELETE", "bookings/" + id, undefined, status);
const move = (id, a, b, status) => req("PATCH", "bookings/" + id, stay(a, b), status);
const confirm = (id, status) => req("POST", "bookings/" + id + "/confirm", undefined, status);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
assert.deepEqual((await get()).bookings, []);
const { pricePerNight: p } = await req("GET", "room");
for (const b of [
  null,
  {},
  stay(1, 2, { guestName: " " }),
  stay(1, 2, { guestName: "X".repeat(101) }),
  stay(1, 2, { checkIn: "2028-02-30" }),
  stay(-1, 1),
  stay(1, 32),
  stay(1, 1),
  stay(1, 2, { hold: 1 }),
  stay(1, 2, { hold: true, waitlist: true }),
])
  await post(b, 400);
await req("GET", "availability?from=abc", undefined, 400);
await req("GET", "bookings/none", undefined, 404);
const a = await post(stay(8, 11, { totalPrice: 1 }));
assert.equal(a.totalPrice, 3 * p);
assert.equal(a.guestName, "Ada");
const b = await post(stay(11, 12));
await post(stay(9, 12), 409);
const w = await post(stay(8, 10, { waitlist: true }));
await confirm(w.id, 409);
await move(a.id, 9, 12, 409);
assert.deepEqual(await get(a.id), a);
await move(a.id, 10, 11);
assert.equal((await get(w.id)).status, "confirmed");
const c = await cancel(w.id);
assert.equal(c.refundAmount, 2 * p);
assert.deepEqual(await cancel(w.id), c);
await confirm(w.id, 409);
for (const d of [0, 1, 2, 6, 7]) {
  const h = await post(stay(d, d + 1, { hold: true }));
  assert.equal(h.status, "held");
  const f = await confirm(h.id);
  assert.deepEqual(await confirm(h.id), f);
  assert.equal((await cancel(h.id)).refundAmount, d >= 7 ? p : d >= 2 ? Math.floor(p / 2) : 0);
}
const racers = await Promise.all(Array.from({ length: 48 }, () => post(stay(20, 21), null)));
assert.equal(racers.filter((x) => x.id).length, 1);
const early = await post(stay(25, 26, { hold: true }));
await wait(200);
const late = await post(stay(26, 27, { hold: true }));
const first = await post(stay(25, 27, { waitlist: true }));
const next = await post(stay(25, 26, { waitlist: true }));
const last = await post(stay(26, 27, { waitlist: true }));
await wait(2100);
await post(stay(25, 26), 409);
await confirm(early.id, 409);
await cancel(late.id, 409);
assert.deepEqual(
  (await get()).bookings.slice(-5).map((x) => x.status),
  ["expired", "expired", "waiting", "confirmed", "confirmed"],
);
await cancel(last.id);
await cancel(next.id);
assert.equal((await get(first.id)).status, "confirmed");
assert.deepEqual(
  (await req("GET", "availability?from=" + date(24) + "&to=" + date(28))).nights.map((n) => n.available),
  [true, false, false, true],
);
// Queue order is based on creation, even when an older stay cannot fit.
const blocker = await post(stay(70, 75, { hold: true }));
const cancelled = await post(stay(70, 72, { waitlist: true }));
assert.equal((await cancel(cancelled.id)).refundAmount, 0);
const oldest = await post(stay(71, 73, { waitlist: true }));
const younger = await post(stay(72, 74, { waitlist: true }));
const separate = await post(stay(73, 75, { waitlist: true }));
await move(oldest.id, 78, 80, 409);
assert.equal((await cancel(blocker.id)).refundAmount, 0);
assert.equal((await get(oldest.id)).status, "confirmed");
assert.equal((await get(younger.id)).status, "waiting");
assert.equal((await get(separate.id)).status, "confirmed");
const month = await post(stay(80, 110, { waitlist: true, guestName: "X".repeat(100) }));
assert.equal(month.totalPrice, 30 * p);
assert.equal(month.status, "confirmed");
await req("PATCH", "bookings/" + month.id, { checkOut: date(86) }, 400);
assert.deepEqual(await get(month.id), month);
const malformed = await fetch(base + "/api/bookings", { method: "POST", body: "{" });
assert.equal(malformed.status, 400);
assert.ok((await malformed.json()).error);
console.log("API tests passed");
