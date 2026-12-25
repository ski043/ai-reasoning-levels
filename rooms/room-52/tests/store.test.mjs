// Booking engine tests with a controllable clock. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BookingStore, ApiError, formatDay, parseDay, dayOf } from "../lib/booking/store.ts";

const PRICE = 24_000;
const START = Date.parse("2027-03-01T12:00:00.000Z");
const DAY = 86_400_000;

function setup({ price = PRICE, hold = 600_000 } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "globe-"));
  const clock = { t: START };
  const open = () => new BookingStore({ dataDir, pricePerNight: price, holdMs: () => hold, now: () => clock.t });
  const ctx = {
    clock,
    store: open(),
    reopen() {
      ctx.store.close();
      ctx.store = open();
    },
    done() {
      ctx.store.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
  return ctx;
}

/** A date `n` days after the fake today. */
const d = (n) => formatDay(dayOf(START) + n);
const stay = (from, to, extra = {}) => ({ guestName: "Ada", checkIn: d(from), checkOut: d(to), ...extra });

function refused(status, work) {
  assert.throws(work, (error) => {
    assert.ok(error instanceof ApiError, `expected ApiError, got ${error}`);
    assert.equal(error.status, status, error.message);
    assert.ok(error.message.length > 5);
    return true;
  });
}

test("validation", () => {
  const c = setup();
  const bad = [
    undefined, null, [], "x", 5,
    {},
    { ...stay(1, 2), guestName: "" },
    { ...stay(1, 2), guestName: "    " },
    { ...stay(1, 2), guestName: "x".repeat(101) },
    { ...stay(1, 2), guestName: 42 },
    { ...stay(1, 2), guestName: "\u200b\u200b" },
    { ...stay(1, 2), guestName: "\u0000\u0007" },
    { ...stay(1, 2), checkIn: "2027-02-30" },
    { ...stay(1, 2), checkIn: "2027-3-05" },
    { ...stay(1, 2), checkIn: "2027-03-05T00:00:00Z" },
    { ...stay(1, 2), checkOut: undefined },
    { ...stay(1, 2), checkOut: 20270305 },
    stay(-1, 2),
    stay(3, 3),
    stay(5, 4),
    stay(1, 32),
    stay(1, 2, { hold: true, waitlist: true }),
    stay(1, 2, { hold: "true" }),
    stay(1, 2, { waitlist: 1 }),
    stay(1, 2, { hold: null }),
  ];
  for (const body of bad) refused(400, () => c.store.create(body));
  assert.equal(c.store.list().bookings.length, 0);

  // The limits themselves are fine.
  assert.equal(c.store.create({ ...stay(0, 1), guestName: `  ${"x".repeat(100)}  ` }).guestName, "x".repeat(100));
  assert.equal(c.store.create(stay(1, 31)).totalPrice, 30 * PRICE);
  assert.equal(c.store.create({ ...stay(31, 32), guestName: "🎄".repeat(100) }).status, "confirmed");
  assert.equal(c.store.create({ ...stay(33, 34), guestName: "👨‍👩‍👧 Zoë" }).guestName, "👨‍👩‍👧 Zoë");
  assert.equal(c.store.create({ guestName: "Leap", checkIn: "2028-02-28", checkOut: "2028-02-29" }).status, "confirmed");
  refused(400, () => c.store.create({ guestName: "Nope", checkIn: "2027-02-29", checkOut: "2027-03-02" }));
  c.done();
});

test("the guest cannot set the price", () => {
  const c = setup();
  const booking = c.store.create(stay(1, 4, { totalPrice: 1, pricePerNight: 1, refundAmount: 99, status: "waiting", id: "me" }));
  assert.equal(booking.totalPrice, 3 * PRICE);
  assert.equal(booking.refundAmount, 0);
  assert.equal(booking.status, "confirmed");
  assert.notEqual(booking.id, "me");
  c.done();
});

test("one guest per night; check-out day is free", () => {
  const c = setup();
  c.store.create(stay(5, 8));
  refused(409, () => c.store.create(stay(7, 9)));
  refused(409, () => c.store.create(stay(4, 6)));
  refused(409, () => c.store.create(stay(6, 7)));
  refused(409, () => c.store.create(stay(4, 9)));
  assert.equal(c.store.create(stay(8, 9)).status, "confirmed");
  assert.equal(c.store.create(stay(4, 5)).status, "confirmed");
  const { nights } = c.store.availability(d(3), d(10));
  assert.deepEqual(nights.map((n) => n.available), [true, false, false, false, false, false, true]);
  assert.deepEqual(c.store.availability(d(3), d(3)), { nights: [] });
  refused(400, () => c.store.availability(d(3), d(2)));
  refused(400, () => c.store.availability(null, d(2)));
  refused(400, () => c.store.availability("2027-13-01", d(2)));
  refused(400, () => c.store.availability("0001-01-01", "9999-12-31"));
  assert.equal(c.store.availability(d(0), d(36_600)).nights.length, 36_600);
  refused(400, () => c.store.availability(d(0), d(36_601)));
  c.done();
});

test("holds expire at exactly holdExpiresAt", () => {
  const c = setup({ hold: 10_000 });
  const held = c.store.create(stay(2, 4, { hold: true }));
  assert.equal(held.status, "held");
  assert.equal(held.holdExpiresAt, new Date(START + 10_000).toISOString());
  c.clock.t = START + 9_999;
  assert.equal(c.store.get(held.id).status, "held");
  assert.equal(c.store.availability(d(2), d(4)).nights[0].available, false);
  c.clock.t = START + 10_000;
  const expired = c.store.get(held.id);
  assert.equal(expired.status, "expired");
  assert.equal(expired.holdExpiresAt, null);
  assert.equal(expired.refundAmount, 0);
  assert.equal(c.store.availability(d(2), d(4)).nights[0].available, true);
  refused(409, () => c.store.confirm(held.id));
  refused(409, () => c.store.cancel(held.id));
  c.done();
});

test("confirm and its refusals", () => {
  const c = setup({ hold: 10_000 });
  const held = c.store.create(stay(2, 4, { hold: true }));
  const confirmed = c.store.confirm(held.id);
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.holdExpiresAt, null);
  assert.deepEqual(c.store.confirm(held.id), confirmed);
  c.clock.t += 60_000;
  assert.equal(c.store.get(held.id).status, "confirmed", "a confirmed hold must not expire later");
  const waiting = c.store.create(stay(2, 3, { waitlist: true }));
  assert.equal(waiting.status, "waiting");
  refused(409, () => c.store.confirm(waiting.id));
  const gone = c.store.create(stay(8, 9));
  c.store.cancel(gone.id);
  refused(409, () => c.store.confirm(gone.id));
  refused(404, () => c.store.confirm("nope"));
  refused(404, () => c.store.get("nope"));
  refused(404, () => c.store.cancel("nope"));
  refused(404, () => c.store.move("nope", stay(1, 2)));
  refused(404, () => c.store.move("nope", undefined));
  c.done();
});

test("refunds follow the days until check-in", () => {
  const c = setup({ price: 12_345 });
  const cases = [
    [0, 1, 0],
    [1, 1, 0],
    [2, 1, Math.floor(12_345 / 2)],
    [6, 1, Math.floor(12_345 / 2)],
    [7, 1, 12_345],
    [40, 3, 3 * 12_345],
  ];
  for (const [from, nights, refund] of cases) {
    const booking = c.store.create(stay(from, from + nights));
    const cancelled = c.store.cancel(booking.id);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.refundAmount, refund, `check-in in ${from} days`);
    c.clock.t += 0;
    assert.deepEqual(c.store.cancel(booking.id), cancelled, "cancelling twice changes nothing");
  }
  const held = c.store.create(stay(20, 22, { hold: true }));
  assert.equal(c.store.cancel(held.id).refundAmount, 0);
  const waitingOn = c.store.create(stay(30, 32));
  const waiting = c.store.create(stay(30, 32, { waitlist: true }));
  assert.equal(c.store.cancel(waiting.id).refundAmount, 0);
  assert.equal(c.store.get(waitingOn.id).status, "confirmed");

  // The refund is fixed at the moment of cancelling.
  const late = c.store.create(stay(10, 11));
  const first = c.store.cancel(late.id);
  c.clock.t += 9 * DAY;
  assert.deepEqual(c.store.cancel(late.id), first);
  c.done();
});

test("moving a booking", () => {
  const c = setup();
  const a = c.store.create(stay(5, 8));
  const b = c.store.create(stay(10, 12));

  const shifted = c.store.move(a.id, { checkIn: d(6), checkOut: d(10) });
  assert.equal(shifted.id, a.id);
  assert.equal(shifted.totalPrice, 4 * PRICE);
  assert.equal(shifted.status, "confirmed");
  assert.equal(c.store.availability(d(5), d(6)).nights[0].available, true);

  refused(409, () => c.store.move(a.id, { checkIn: d(8), checkOut: d(11) }));
  assert.deepEqual(c.store.get(a.id), shifted, "a refused move changes nothing");
  assert.equal(c.store.availability(d(6), d(10)).nights.every((n) => !n.available), true);

  refused(400, () => c.store.move(a.id, { checkIn: d(8) }));
  refused(400, () => c.store.move(a.id, { checkIn: d(-2), checkOut: d(1) }));
  refused(400, () => c.store.move(a.id, { checkIn: d(1), checkOut: d(32) }));
  refused(400, () => c.store.move(a.id, "tomorrow"));

  const held = c.store.create(stay(20, 22, { hold: true }));
  refused(409, () => c.store.move(held.id, { checkIn: d(23), checkOut: d(24) }));
  const waiting = c.store.create(stay(10, 12, { waitlist: true }));
  refused(409, () => c.store.move(waiting.id, { checkIn: d(23), checkOut: d(24) }));
  c.store.cancel(b.id);
  assert.equal(c.store.get(waiting.id).status, "confirmed");
  refused(409, () => c.store.move(b.id, { checkIn: d(23), checkOut: d(24) }));
  c.done();
});

test("a stay that has begun can no longer be moved", () => {
  const c = setup();
  const booking = c.store.create(stay(0, 3));
  // The day of arrival is still open to changes, as SPEC.md has it.
  c.store.move(booking.id, { checkIn: d(0), checkOut: d(4) });
  c.clock.t += DAY;
  const before = c.store.get(booking.id);
  refused(409, () => c.store.move(booking.id, { checkIn: d(20), checkOut: d(23) }));
  assert.deepEqual(c.store.get(booking.id), before);
  assert.equal(c.store.cancel(booking.id).refundAmount, 0);
  c.done();
});

test("holds that run out in the same instant free all their nights for the list", () => {
  const c = setup({ hold: 10_000 });
  c.store.create(stay(3, 5, { hold: true }));
  c.store.create(stay(9, 11, { hold: true }));
  const early = c.store.create(stay(3, 4, { waitlist: true }));
  const late = c.store.create(stay(10, 11, { waitlist: true }));
  c.clock.t += 10_000;
  assert.equal(c.store.get(early.id).status, "confirmed");
  assert.equal(c.store.get(late.id).status, "confirmed");
  c.done();
});

test("the waiting list is served oldest first and skips what does not fit", () => {
  const c = setup();
  const a = c.store.create(stay(10, 13));
  const b = c.store.create(stay(13, 15));
  const w1 = c.store.create(stay(11, 14, { waitlist: true })); // needs both a and b gone
  const w2 = c.store.create(stay(10, 12, { waitlist: true })); // fits once a is gone
  const w3 = c.store.create(stay(11, 13, { waitlist: true })); // loses against w2
  const w4 = c.store.create(stay(12, 13, { waitlist: true })); // fits after w2
  assert.deepEqual([w1, w2, w3, w4].map((w) => w.status), ["waiting", "waiting", "waiting", "waiting"]);
  assert.equal(w1.totalPrice, 3 * PRICE);

  c.store.cancel(a.id);
  const status = (x) => c.store.get(x.id).status;
  assert.deepEqual([w1, w2, w3, w4].map(status), ["waiting", "confirmed", "waiting", "confirmed"]);
  refused(409, () => c.store.create(stay(10, 11)));

  c.store.cancel(b.id);
  assert.equal(status(w1), "waiting", "w1 still overlaps w2 and w4 and keeps its place");
  c.store.cancel(w2.id);
  c.store.cancel(w4.id);
  assert.equal(status(w1), "confirmed");
  assert.equal(status(w3), "waiting");

  const free = c.store.create(stay(40, 42, { waitlist: true }));
  assert.equal(free.status, "confirmed", "waitlist=true on free nights books straight away");
  c.done();
});

test("a move frees nights for the waiting list", () => {
  const c = setup();
  const a = c.store.create(stay(10, 14));
  const w = c.store.create(stay(10, 12, { waitlist: true }));
  c.store.move(a.id, { checkIn: d(12), checkOut: d(16) });
  assert.equal(c.store.get(w.id).status, "confirmed");
  c.done();
});

test("expiries are replayed one instant at a time, even after being offline", () => {
  const c = setup({ hold: 10_000 });
  const first = c.store.create(stay(10, 12, { hold: true }));
  c.clock.t += 5_000;
  const second = c.store.create(stay(12, 14, { hold: true }));
  const big = c.store.create(stay(10, 14, { waitlist: true }));
  const small = c.store.create(stay(10, 12, { waitlist: true }));
  // Nobody calls while both holds run out, and the app restarts in between.
  c.clock.t += 3_600_000;
  c.reopen();
  assert.equal(c.store.get(first.id).status, "expired");
  assert.equal(c.store.get(second.id).status, "expired");
  // At the first expiry only nights 10–11 were free, so the younger, smaller
  // request had to win; handling both expiries at once would give `big`.
  assert.equal(c.store.get(small.id).status, "confirmed");
  assert.equal(c.store.get(big.id).status, "waiting");
  c.done();
});

test("a hold that ran out while the app was off is served as of that moment", () => {
  const c = setup({ hold: 60_000 });
  c.clock.t = Date.parse("2027-03-01T23:58:00.000Z");
  const held = c.store.create(stay(0, 2, { hold: true }));
  const today = c.store.create(stay(0, 1, { waitlist: true }));
  // Comes back the next day: at 23:59 on the 1st, check-in was still "today".
  c.clock.t = Date.parse("2027-03-03T08:00:00.000Z");
  c.reopen();
  assert.equal(c.store.get(held.id).status, "expired");
  assert.equal(c.store.get(today.id).status, "confirmed");
  c.done();
});

test("a waiting stay that starts before today is never confirmed", () => {
  const c = setup();
  const a = c.store.create(stay(1, 4));
  const w = c.store.create(stay(1, 3, { waitlist: true }));
  c.clock.t = START + 2 * DAY; // check-in of both was yesterday
  c.store.cancel(a.id);
  assert.equal(c.store.get(w.id).status, "waiting");
  assert.equal(c.store.availability(d(2), d(3)).nights[0].available, true);
  c.done();

  // The same through a hold that expires after check-in has passed.
  const h = setup({ hold: 3 * DAY });
  h.store.create(stay(1, 4, { hold: true }));
  const late = h.store.create(stay(2, 3, { waitlist: true }));
  h.clock.t = START + 10 * DAY;
  assert.equal(h.store.get(late.id).status, "waiting");
  h.done();
});

test("expiry is applied, and kept, even when the request itself is refused", () => {
  const c = setup({ hold: 1_000 });
  const held = c.store.create(stay(3, 4, { hold: true }));
  const waiting = c.store.create(stay(3, 4, { waitlist: true }));
  c.clock.t += 5_000;
  // A newcomer must never get nights that a waiting guest should get.
  refused(409, () => c.store.create(stay(3, 4)));
  c.reopen();
  assert.equal(c.store.get(held.id).status, "expired");
  assert.equal(c.store.get(waiting.id).status, "confirmed");
  c.done();
});

test("bookings survive a restart, in creation order", () => {
  const c = setup();
  const made = [c.store.create(stay(1, 2)), c.store.create(stay(2, 3, { hold: true })), c.store.create(stay(1, 2, { waitlist: true }))];
  c.reopen();
  assert.deepEqual(c.store.list().bookings, made);
  c.done();
});

test("random operations agree with a simple reference model", () => {
  // The model processes every expiry eagerly, as a timer would.
  let seed = 7;
  const seen = { held: 0, confirmed: 0, waiting: 0, cancelled: 0, expired: 0, promoted: 0 };
  const random = (n) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };

  for (let round = 0; round < 25; round++) {
    const hold = 2 * DAY + random(5) * 3_600_000;
    const c = setup({ hold });
    const model = [];
    const covers = (a, b) => a.from < b.to && b.from < a.to;
    const takes = (b) => b.status === "held" || b.status === "confirmed";
    const free = (stayIn, skip) => !model.some((m) => m !== skip && takes(m) && covers(m, stayIn));
    const serve = (today) => {
      for (const m of model) {
        if (m.status === "waiting" && m.from >= today && free(m, m)) {
          m.status = "confirmed";
          seen.promoted++;
        }
      }
    };
    const advance = (to) => {
      for (;;) {
        const due = model.filter((m) => m.status === "held" && m.expires <= to);
        if (!due.length) break;
        const at = Math.min(...due.map((m) => m.expires));
        for (const m of due) if (m.expires === at) m.status = "expired";
        serve(dayOf(at));
      }
      c.clock.t = to;
    };
    const dates = () => {
      const today = dayOf(c.clock.t);
      const from = today + random(14);
      return { from, to: from + 1 + random(4) };
    };
    const attempt = (work, ok) => {
      let status = 200;
      let value;
      try {
        value = work();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        status = error.status;
      }
      assert.equal(status === 200, ok, `store said ${status}, model expected ${ok ? "success" : "refusal"}`);
      return value;
    };

    for (let step = 0; step < 160; step++) {
      const today = dayOf(c.clock.t);
      const pick = model.length ? model[random(model.length)] : null;
      switch (random(8)) {
        case 0:
        case 1:
        case 2: {
          const s = dates();
          const kind = ["plain", "hold", "waitlist"][random(3)];
          const fits = free(s);
          const body = { guestName: `g${step}`, checkIn: formatDay(s.from), checkOut: formatDay(s.to), hold: kind === "hold", waitlist: kind === "waitlist" };
          const made = attempt(() => c.store.create(body), fits || kind === "waitlist");
          if (made) {
            const status = !fits ? "waiting" : kind === "hold" ? "held" : "confirmed";
            model.push({ ...s, id: made.id, status, expires: c.clock.t + hold, refund: 0 });
            if (status === "held") seen.held++;
          }
          break;
        }
        case 3: {
          if (!pick) break;
          const ok = pick.status === "held" || pick.status === "confirmed";
          attempt(() => c.store.confirm(pick.id), ok);
          if (ok) pick.status = "confirmed";
          break;
        }
        case 4: {
          if (!pick) break;
          const s = dates();
          // A stay that has already begun stays where it is.
          const ok = pick.status === "confirmed" && pick.from >= today && free(s, pick);
          attempt(() => c.store.move(pick.id, { checkIn: formatDay(s.from), checkOut: formatDay(s.to) }), ok);
          if (ok) {
            Object.assign(pick, s);
            serve(today);
          }
          break;
        }
        case 5: {
          if (!pick) break;
          const ok = pick.status !== "expired";
          attempt(() => c.store.cancel(pick.id), ok);
          if (ok && pick.status !== "cancelled") {
            if (pick.status === "confirmed") {
              const days = pick.from - today;
              const total = (pick.to - pick.from) * PRICE;
              pick.refund = days >= 7 ? total : days >= 2 ? Math.floor(total / 2) : 0;
            }
            pick.status = "cancelled";
            serve(today);
          }
          break;
        }
        case 6:
          c.reopen();
          break;
        default:
          advance(c.clock.t + random(3) * DAY + random(48) * 3_600_000);
      }
      advance(c.clock.t);

      const actual = c.store.list().bookings;
      assert.deepEqual(
        actual.map((b) => [b.id, b.status, b.checkIn, b.checkOut, b.totalPrice, b.refundAmount]),
        model.map((m) => [m.id, m.status, formatDay(m.from), formatDay(m.to), (m.to - m.from) * PRICE, m.refund]),
      );
      // Invariants: no night twice, and nobody waiting who would fit.
      const taken = new Set();
      for (const b of actual.filter(takes)) {
        for (let day = parseDay(b.checkIn); day < parseDay(b.checkOut); day++) {
          assert.ok(!taken.has(day), "a night was given to two bookings");
          taken.add(day);
        }
      }
      for (const b of actual.filter((x) => x.status === "waiting" && parseDay(x.checkIn) >= dayOf(c.clock.t))) {
        let blocked = false;
        for (let day = parseDay(b.checkIn); day < parseDay(b.checkOut); day++) blocked ||= taken.has(day);
        assert.ok(blocked, "a waiting stay fits but was not confirmed");
      }
    }
    for (const m of model) if (m.status !== "held") seen[m.status]++;
    c.done();
  }
  // Make sure the random walk really reached every corner.
  for (const [what, count] of Object.entries(seen)) assert.ok(count >= 20, `only ${count} × ${what}`);
});
