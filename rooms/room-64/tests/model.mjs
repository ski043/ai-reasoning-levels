import assert from "node:assert/strict";
import { test } from "node:test";
import { temporaryHotel } from "./server.mjs";

// The independent model occupies individual nights, while SQLite uses half-open
// intervals. Use the same seed for every run so a failing operation is repeatable.
test("compares 1,800 reservations and changes to a nightly allocation model", { timeout: 60000 }, async (t) => {
  const room = temporaryHotel();
  t.after(room.cleanup);
  let seed = 4701147;
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const origin = Date.now();
  const at = (n) => new Date(origin + n * 86400000).toISOString().slice(0, 10);
  const when = (d) => Math.round((Date.parse(d) - Date.parse(at(0))) / 86400000);
  const urls = await Promise.all([room.start(1200), room.start(1200)]);
  const request = async (method, path, status, data) => {
    const r = await fetch(pick(urls) + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const v = await r.json();
    assert.equal(r.status, status, method + " " + path + " " + JSON.stringify(data) + " " + JSON.stringify(v));
    return v;
  };
  const rate = (await request("GET", "/room", 200)).pricePerNight;
  const rows = [],
    claimed = new Map();
  const fits = (s, e, id = -1) =>
    Array.from({ length: e - s }, (_, i) => s + i).every((x) => !claimed.has(x) || claimed.get(x) === id);
  const consume = (b) => {
    for (let i = when(b.checkIn); i < when(b.checkOut); i++) {
      assert.ok(!claimed.has(i));
      claimed.set(i, b.id);
    }
  };
  const release = (b) => {
    for (let i = when(b.checkIn); i < when(b.checkOut); i++) {
      assert.equal(claimed.get(i), b.id);
      claimed.delete(i);
    }
  };
  let promotions = 0;
  const promote = () => {
    for (const b of rows)
      if (b.status === "waiting" && fits(when(b.checkIn), when(b.checkOut))) {
        b.status = "confirmed";
        consume(b);
        promotions++;
      }
  };
  for (let i = 0; i < 1800; i++) {
    const s = Math.floor(rng() * 51),
      len = Math.max(1, Math.ceil(rng() ** 2 * 10)),
      e = s + len;
    const periods = { checkIn: at(s), checkOut: at(e) };
    const active = rows.filter((b) => b.status !== "cancelled");
    const b = pick(active);
    const action = rng();
    if (!b || action < 0.414) {
      const mode = pick([{}, { hold: true }, { waitlist: true }, { waitlist: true }]);
      const guestName = "Guest " + i;
      const busy = !fits(s, e),
        ok = !busy || mode.waitlist;
      const value = await request("POST", "/bookings", ok ? 201 : 409, { ...periods, ...mode, guestName });
      if (ok) {
        const model = {
          guestName,
          ...periods,
          id: value.id,
          totalPrice: rate * len,
          status: busy ? "waiting" : mode.hold ? "held" : "confirmed",
          refundAmount: 0,
          holdExpiresAt: mode.hold ? value.holdExpiresAt : null,
        };
        assert.deepEqual(value, model);
        rows.push(model);
        if (!busy) consume(model);
      }
    } else if (action < 0.68) {
      const ok = b.status === "confirmed" && fits(s, e, b.id);
      const value = await request("PATCH", "/bookings/" + b.id, ok ? 200 : 409, periods);
      if (ok) {
        release(b);
        Object.assign(b, periods, { totalPrice: len * rate });
        consume(b);
        promote();
        assert.deepEqual(value, b);
      }
    } else if (action < 0.883) {
      const value = await request("DELETE", "/bookings/" + b.id, 200);
      if (b.status !== "waiting") release(b);
      if (b.status === "confirmed")
        b.refundAmount = b.totalPrice * (when(b.checkIn) < 2 ? 0 : when(b.checkIn) < 7 ? 0.5 : 1);
      b.status = "cancelled";
      b.holdExpiresAt = null;
      promote();
      assert.deepEqual(value, b);
    } else {
      const ok = b.status !== "waiting";
      const value = await request("POST", "/bookings/" + b.id + "/confirm", ok ? 200 : 409);
      if (ok) {
        b.status = "confirmed";
        b.holdExpiresAt = null;
        assert.deepEqual(value, b);
      }
    }
    if (i % 45 === 0 || i === 1799) {
      const days = (await request("GET", "/availability?from=" + at(0) + "&to=" + at(65), 200)).nights;
      assert.deepEqual(
        days,
        Array.from({ length: 65 }, (_, i) => ({ date: at(i), available: !claimed.has(i) }))
      );
      const actual = (await request("GET", "/bookings", 200)).bookings;
      assert.deepEqual(actual, rows);
    }
  }
  assert.ok(rows.length > 300);
  assert.ok(promotions > 50);
});
