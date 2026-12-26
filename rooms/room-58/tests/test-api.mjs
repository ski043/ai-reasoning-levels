import assert from "node:assert/strict";
const base = "http://localhost:3785/api/bookings";
async function api(path = "", method = "GET", body) {
  const res = await fetch(base + path, { method, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) assert.ok(data.error);
  return [res.status, data];
}
const book = (extra = {}) =>
  api("", "POST", {
    guestName: "Ada",
    checkIn: "2090-02-01",
    checkOut: "2090-02-04",
    ...extra,
  });
const get = async (s) => (await api("/" + s.id))[1];
const cancel = async (s) => (await api("/" + s.id, "DELETE"))[1];
assert.equal((await book({ checkIn: "2090-02-30" }))[0], 400);
assert.equal((await book({ hold: true, waitlist: true }))[0], 400);
const all = await Promise.all(
  Array.from({ length: 40 }, () => book({ totalPrice: 1 })),
);
assert.equal(all.filter(([s]) => s === 409).length, 39);
const first = all.find(([s]) => s === 201)[1];
assert.equal(first.totalPrice, 77400);
const next = (await book({ checkIn: "2090-02-04", checkOut: "2090-02-05" }))[1];
assert.equal(next.status, "confirmed");
assert.equal(
  (
    await api("/" + first.id, "PATCH", {
      checkIn: "2090-02-03",
      checkOut: "2090-02-06",
    })
  )[0],
  409,
);
assert.deepEqual(await get(first), first);
const q = (await book({ waitlist: true, checkOut: "2090-02-02" }))[1];
await api("/" + first.id, "PATCH", {
  checkIn: "2090-02-02",
  checkOut: "2090-02-04",
});
assert.equal((await get(q)).status, "confirmed");
assert.equal((await cancel(first)).refundAmount, 51600);
await cancel(q);
const held = (await book({ hold: true }))[1];
const w = (await book({ waitlist: true }))[1],
  w2 = (await book({ waitlist: true }))[1];
await new Promise((r) => setTimeout(r, 2100));
assert.equal((await get(held)).status, "expired");
assert.equal((await get(w)).status, "confirmed");
assert.equal((await get(w2)).status, "waiting");
await cancel(w);
assert.equal((await get(w2)).status, "confirmed");
await cancel(w2);
await cancel(next);
console.log("passed");
