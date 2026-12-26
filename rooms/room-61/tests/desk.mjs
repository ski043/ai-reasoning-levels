// Run against a fresh test directory, with HOLD_SECONDS=3.
import assert from "node:assert/strict"
const base = process.env.TEST_URL || "http://localhost:3161"
const now = Date.now()
const date = (n) => new Date(now + 86400000 * n).toISOString().slice(0, 10)
const stay = (a, b, extra) => ({ guestName: "  Alice  ", checkIn: date(a), checkOut: date(b), ...extra })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function api(path, method = "GET", body, status = 200) {
  const res = await fetch(base + "/api/" + path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  })
  const data = await res.json()
  assert.equal(res.status, status, JSON.stringify({ path, method, body, data }))
  if (status >= 400) assert.ok(data.error)
  return data
}
const create = (a, b, opts, s = 201) => api("bookings", "POST", stay(a, b, opts), s)
const lookup = ({ id }, method = "GET", body, s) => api("bookings/" + id, method, body, s)
const cancel = (b) => lookup(b, "DELETE")
const confirm = (b, s) => api("bookings/" + b.id + "/confirm", "POST", undefined, s)
const waitlist = { waitlist: true }
const availability = async (a, b) =>
  (await api("availability?from=" + date(a) + "&to=" + date(b))).nights.map((n) => n.available)
const price = (await api("room")).pricePerNight
assert.ok(price > 0)
assert.deepEqual(await api("bookings"), { bookings: [] })
for (const bad of [
  { guestName: "  " },
  { guestName: "a".repeat(101) },
  { hold: 1 },
  { hold: null },
  { hold: true, waitlist: true },
  { checkIn: "2029-02-29" },
  { checkOut: "2029-6-01" },
  { checkOut: date(45) },
  { checkIn: date(-1) },
  { checkIn: date(14) },
])
  await create(10, 14, bad, 400)
await api("availability?from=xyz", "GET", undefined, 400)
await api("bookings/no", "GET", undefined, 404)
await api("bookings", "POST", null, 400)
const b = await create(10, 14, { totalPrice: 1, pricePerNight: 1, status: "held" })
assert.equal(b.totalPrice, 4 * price)
assert.equal(b.guestName, "Alice")
assert.deepEqual(await confirm(b), b)
const c = await create(14, 15, waitlist)
assert.equal(c.status, "confirmed")
const d = await create(10, 11, waitlist)
assert.equal(d.status, "waiting")
await confirm(d, 409)
await lookup(b, "PATCH", stay(12, 16), 409)
assert.deepEqual(await lookup(b), b)
assert.deepEqual(await availability(9, 16), [true, false, false, false, false, false, true])
assert.equal((await lookup(b, "PATCH", stay(12, 14))).totalPrice, price * 2)
assert.equal((await lookup(d)).status, "confirmed")
await create(12, 13, { hold: true }, 409)
const f = await create(12, 13, waitlist)
assert.equal((await cancel(f)).refundAmount, 0)
assert.equal((await cancel(c)).refundAmount, price)
assert.deepEqual(await cancel(c), await cancel(c))
for (const x of [0, 1, 2, 6, 7]) {
  const t = await create(x, x + 1)
  assert.equal((await cancel(t)).refundAmount, x >= 7 ? price : x >= 2 ? Math.floor(price / 2) : 0)
}
const held = await create(18, 19, { hold: true })
assert.equal((await confirm(held)).holdExpiresAt, null)
const early = await create(20, 21, { hold: true })
await sleep(180)
const late = await create(21, 22, { hold: true })
const first = await create(20, 22, waitlist)
const second = await create(20, 21, waitlist)
const third = await create(21, 22, waitlist)
await sleep(3100)
await create(20, 21, {}, 409)
await confirm(early, 409)
await lookup(late, "DELETE", undefined, 409)
assert.equal((await lookup(first)).status, "waiting")
assert.equal((await lookup(second)).status, "confirmed")
assert.equal((await lookup(third)).status, "confirmed")
const results = await Promise.all(
  Array.from({ length: 60 }, () =>
    fetch(base + "/api/bookings", { method: "POST", body: JSON.stringify(stay(80, 110)) }),
  ),
)
assert.equal(results.filter((r) => r.status === 201).length, 1)
assert.equal(results.filter((r) => r.status === 409).length, 59)
const all = (await api("bookings")).bookings
assert.equal(all[0].id, b.id)
assert.equal(all[1].id, c.id)
console.log("Booking tests passed. Stored", all.length, "records.")
