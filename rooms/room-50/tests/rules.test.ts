import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { refundFor } from "../lib/booking/store.ts";
import { DAY, hotel, PRICE, rejects } from "./helpers.ts";

describe("booking", () => {
  test("creates a confirmed booking at the hotel's price", () => {
    const h = hotel();
    const booking = h.book("  Ada Lovelace ", "2027-03-01", "2027-03-04", { totalPrice: 1 });
    assert.deepEqual(booking, {
      id: booking.id,
      guestName: "Ada Lovelace",
      checkIn: "2027-03-01",
      checkOut: "2027-03-04",
      totalPrice: 3 * PRICE,
      status: "confirmed",
      holdExpiresAt: null,
      refundAmount: 0,
    });
    assert.deepEqual(h.store.get(booking.id), booking);
  });

  test("gives a night to one guest, and the check-out day to the next", () => {
    const h = hotel();
    h.book("A", "2027-03-02", "2027-03-05");
    for (const [from, to] of [
      ["2027-03-01", "2027-03-03"],
      ["2027-03-04", "2027-03-06"],
      ["2027-03-03", "2027-03-04"],
      ["2027-03-01", "2027-03-09"],
    ]) {
      rejects(409, () => h.book("B", from, to));
    }
    assert.equal(h.book("Before", "2027-03-01", "2027-03-02").status, "confirmed");
    assert.equal(h.book("After", "2027-03-05", "2027-03-06").status, "confirmed");
    assert.deepEqual(
      h.store.availability("2027-02-28", "2027-03-07").map((n) => [n.date.slice(8), n.available]),
      [["28", true], ["01", false], ["02", false], ["03", false], ["04", false], ["05", false], ["06", true]],
    );
  });

  test("rejects invalid requests", () => {
    const h = hotel();
    const ok = { guestName: "Ada", checkIn: "2027-03-01", checkOut: "2027-03-02" };
    const bad: unknown[] = [
      null, [], "x", 7, {},
      { ...ok, guestName: undefined }, { ...ok, guestName: "" }, { ...ok, guestName: "   \n" },
      { ...ok, guestName: 42 }, { ...ok, guestName: ["Ada"] }, { ...ok, guestName: "a".repeat(101) },
      { ...ok, guestName: "🎄".repeat(101) },
      { ...ok, checkIn: undefined }, { ...ok, checkOut: undefined }, { ...ok, checkOut: null },
      { ...ok, checkIn: "2027-02-28" }, { ...ok, checkOut: "2027-03-01" }, { ...ok, checkOut: "2027-02-20" },
      { ...ok, checkOut: "2027-04-01" }, { ...ok, checkIn: "2027-02-30", checkOut: "2027-03-02" },
      { ...ok, checkOut: "2027-13-01" }, { ...ok, checkOut: "2027-02-29" }, { ...ok, checkOut: "2027-3-2" },
      { ...ok, checkOut: "02.03.2027" }, { ...ok, checkOut: "2027-03-02T00:00:00Z" }, { ...ok, checkOut: " 2027-03-02" },
      { ...ok, checkOut: "2027-03-02\n" }, { ...ok, checkIn: 20270301 }, { ...ok, checkOut: "+010000-01-01" },
      { ...ok, hold: "true" }, { ...ok, waitlist: 1 }, { ...ok, hold: null }, { ...ok, hold: true, waitlist: true },
    ];
    for (const input of bad) rejects(400, () => h.store.create(input));
    assert.deepEqual(h.store.list(), []);
  });

  test("accepts the edges of what is valid", () => {
    const h = hotel();
    assert.equal(h.book("a".repeat(100), "2027-03-01", "2027-03-31").totalPrice, 30 * PRICE);
    assert.equal(h.book("🎄".repeat(100), "2028-02-29", "2028-03-01").guestName, "🎄".repeat(100));
    assert.equal(h.book(` ${"b".repeat(100)}  `, "9999-12-30", "9999-12-31").guestName, "b".repeat(100));
    assert.equal(h.book("No flags", "2027-05-01", "2027-05-02", { hold: false, waitlist: false }).status, "confirmed");
  });

  test("today is the UTC day, right up to midnight", () => {
    const h = hotel({ start: Date.parse("2027-03-01T23:59:59.999Z") });
    assert.equal(h.book("Late", "2027-03-01", "2027-03-02").status, "confirmed");
    h.clock.at += 1;
    rejects(400, () => h.book("Too late", "2027-03-01", "2027-03-02"));
  });

  test("gives every booking a code of its own that is easy to read out", () => {
    const h = hotel();
    const codes = Array.from({ length: 300 }, () => h.book("A", "2027-03-01", "2027-03-02", { waitlist: true }).id);
    assert.equal(new Set(codes).size, codes.length);
    for (const code of codes) assert.match(code, /^DM-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  });

  test("lists every booking in the order it was created", () => {
    const h = hotel();
    const names = Array.from({ length: 12 }, (_, i) => `Guest ${i}`);
    names.forEach((name, i) => h.book(name, `2027-04-${10 + i}`, `2027-04-${11 + i}`));
    h.store.cancel(h.store.list()[3].id);
    h.restart();
    assert.deepEqual(h.store.list().map((b) => b.guestName), names);
  });
});

describe("availability", () => {
  test("rejects ranges that make no sense", () => {
    const h = hotel();
    for (const [from, to] of [[null, null], ["2027-03-01", null], ["2027-03-02", "2027-03-01"], ["2027-02-30", "2027-03-03"], ["x", "y"], ["0001-01-01", "9999-12-31"]]) {
      rejects(400, () => h.store.availability(from, to));
    }
    assert.deepEqual(h.store.availability("2027-03-01", "2027-03-01"), []);
    assert.equal(h.store.availability("2027-01-01", "2037-01-01").length, 3653);
  });
});

describe("holds", () => {
  test("take up their nights, and free them at the very moment they run out", () => {
    const h = hotel({ holdSeconds: 600 });
    const hold = h.book("Holder", "2027-03-02", "2027-03-03", { hold: true });
    assert.equal(hold.status, "held");
    assert.equal(hold.holdExpiresAt, "2027-03-01T12:10:00.000Z");
    rejects(409, () => h.book("B", "2027-03-02", "2027-03-03"));

    h.clock.at += 599_999;
    assert.equal(h.store.get(hold.id).status, "held");
    rejects(409, () => h.book("B", "2027-03-02", "2027-03-03"));

    h.clock.at += 1;
    assert.deepEqual(h.store.availability("2027-03-02", "2027-03-03"), [{ date: "2027-03-02", available: true }]);
    assert.deepEqual(h.store.get(hold.id), { ...hold, status: "expired", holdExpiresAt: null });
    assert.equal(h.book("B", "2027-03-02", "2027-03-03").status, "confirmed");
  });

  test("can be confirmed until they run out, and confirming twice is harmless", () => {
    const h = hotel();
    const a = h.book("A", "2027-03-02", "2027-03-03", { hold: true });
    const b = h.book("B", "2027-03-05", "2027-03-06", { hold: true });
    h.clock.at += 599_999;
    const confirmed = h.store.confirm(a.id);
    assert.deepEqual(confirmed, { ...a, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual(h.store.confirm(a.id), confirmed);
    h.clock.at += 1;
    rejects(409, () => h.store.confirm(b.id));
    rejects(404, () => h.store.confirm("nobody"));
    assert.equal(h.store.get(a.id).status, "confirmed");
  });

  test("restarting neither extends nor forgets a hold", () => {
    const h = hotel();
    const hold = h.book("A", "2027-03-02", "2027-03-03", { hold: true });
    h.restart(300_000);
    assert.deepEqual(h.store.get(hold.id), hold);
    h.restart(299_999);
    assert.deepEqual(h.store.get(hold.id), hold);
    h.restart(1);
    assert.equal(h.store.get(hold.id).status, "expired");
  });
});

describe("changing and cancelling", () => {
  test("moves a booking, also onto its own old nights", () => {
    const h = hotel();
    const a = h.book("A", "2027-03-10", "2027-03-14");
    h.book("B", "2027-03-16", "2027-03-18");
    const moved = h.store.move(a.id, { checkIn: "2027-03-12", checkOut: "2027-03-16", totalPrice: 5 });
    assert.deepEqual(moved, { ...a, checkIn: "2027-03-12", checkOut: "2027-03-16" });
    assert.deepEqual(h.store.move(a.id, { checkIn: "2027-03-12", checkOut: "2027-03-13" }).totalPrice, PRICE);
    rejects(409, () => h.store.move(a.id, { checkIn: "2027-03-15", checkOut: "2027-03-17" }));
    assert.equal(h.store.get(a.id).checkOut, "2027-03-13");
    assert.deepEqual(h.store.availability("2027-03-10", "2027-03-14").map((n) => n.available), [true, true, false, true]);
  });

  test("only moves confirmed bookings, with valid dates", () => {
    const h = hotel();
    const to = { checkIn: "2027-04-01", checkOut: "2027-04-02" };
    const a = h.book("A", "2027-03-10", "2027-03-14");
    const held = h.book("Held", "2027-03-20", "2027-03-21", { hold: true });
    const waiting = h.book("Waiting", "2027-03-10", "2027-03-11", { waitlist: true });
    for (const { id } of [held, waiting]) rejects(409, () => h.store.move(id, to));
    rejects(404, () => h.store.move("nobody", to));
    for (const body of [null, [], {}, { checkIn: to.checkIn }, { checkOut: to.checkOut }, { ...to, checkIn: "2027-02-01" }, { ...to, checkOut: to.checkIn }, { ...to, checkOut: "2027-05-02" }]) {
      rejects(400, () => h.store.move(a.id, body));
    }
    assert.deepEqual(h.store.get(a.id), a);
    h.store.cancel(a.id);
    rejects(409, () => h.store.move(a.id, to));
  });

  test("refunds by the number of days until check-in", () => {
    const cases: [string, number][] = [
      ["2027-03-01", 0], ["2027-03-02", 0], ["2027-03-03", 0.5], ["2027-03-07", 0.5], ["2027-03-08", 1], ["2027-06-01", 1],
    ];
    for (const [checkIn, share] of cases) {
      const h = hotel({ start: Date.parse("2027-03-01T23:59:00Z") });
      const day = Date.parse(checkIn) + 3 * DAY;
      const booking = h.book("A", checkIn, new Date(day).toISOString().slice(0, 10));
      const cancelled = h.store.cancel(booking.id);
      assert.deepEqual(cancelled, { ...booking, status: "cancelled", refundAmount: 3 * PRICE * share }, checkIn);
      assert.deepEqual(h.store.cancel(booking.id), cancelled);
      assert.equal(h.store.availability(checkIn, "2027-06-10").every((n) => n.available), true);
    }
  });

  test("rounds half refunds down, and gives nothing back once the stay has begun", () => {
    assert.equal(refundFor(25121, 6), 12560);
    assert.equal(refundFor(25121, 2), 12560);
    assert.equal(refundFor(25121, 1), 0);
    assert.equal(refundFor(25121, -3), 0);
    assert.equal(refundFor(25121, 7), 25121);
  });

  test("cancels holds and waiting places without a refund, but not expired holds", () => {
    const h = hotel();
    const held = h.book("Held", "2027-04-20", "2027-04-21", { hold: true });
    const waiting = h.book("Waiting", "2027-04-20", "2027-04-21", { waitlist: true });
    assert.deepEqual(h.store.cancel(waiting.id), { ...waiting, status: "cancelled" });
    assert.deepEqual(h.store.cancel(held.id), { ...held, status: "cancelled", holdExpiresAt: null });
    assert.equal(h.store.get(waiting.id).status, "cancelled");
    const lost = h.book("Lost", "2027-04-20", "2027-04-21", { hold: true });
    h.clock.at += 600_000;
    rejects(409, () => h.store.cancel(lost.id));
    rejects(404, () => h.store.cancel("nobody"));
    rejects(409, () => h.store.confirm(held.id));
  });
});

describe("the waiting list", () => {
  test("is only for nights that are taken", () => {
    const h = hotel();
    assert.equal(h.book("A", "2027-03-05", "2027-03-07", { waitlist: true }).status, "confirmed");
    const b = h.book("B", "2027-03-06", "2027-03-08", { waitlist: true });
    assert.deepEqual([b.status, b.totalPrice, b.holdExpiresAt], ["waiting", 2 * PRICE, null]);
    assert.equal(h.store.availability("2027-03-07", "2027-03-08")[0].available, true);
    rejects(409, () => h.store.confirm(b.id));
  });

  test("is served oldest first, skipping those that still do not fit", () => {
    const h = hotel();
    const a = h.book("A", "2027-03-10", "2027-03-12");
    h.book("Other", "2027-03-12", "2027-03-13");
    h.book("Long", "2027-03-10", "2027-03-13", { waitlist: true });
    h.book("First", "2027-03-10", "2027-03-11", { waitlist: true });
    h.book("Clash", "2027-03-10", "2027-03-12", { waitlist: true });
    h.book("Second", "2027-03-11", "2027-03-12", { waitlist: true });
    h.store.cancel(a.id);
    assert.deepEqual(h.statuses(), {
      A: "cancelled", Other: "confirmed", Long: "waiting", First: "confirmed", Clash: "waiting", Second: "confirmed",
    });
    rejects(409, () => h.book("New", "2027-03-10", "2027-03-11"));
  });

  test("is served when a booking moves away", () => {
    const h = hotel();
    const a = h.book("A", "2027-03-10", "2027-03-14");
    h.book("W", "2027-03-10", "2027-03-12", { waitlist: true });
    h.store.move(a.id, { checkIn: "2027-03-11", checkOut: "2027-03-14" });
    assert.equal(h.statuses().W, "waiting");
    h.store.move(a.id, { checkIn: "2027-03-12", checkOut: "2027-03-14" });
    assert.equal(h.statuses().W, "confirmed");
  });

  test("beats a new guest to the nights of a hold that ran out", () => {
    const h = hotel();
    h.book("Holder", "2027-03-10", "2027-03-12", { hold: true });
    h.book("W", "2027-03-11", "2027-03-12", { waitlist: true });
    h.clock.at += 600_000;
    rejects(409, () => h.book("New", "2027-03-11", "2027-03-12"));
    assert.deepEqual(h.statuses(), { Holder: "expired", W: "confirmed" });
  });

  test("handles holds that ran out while the app was off one by one", () => {
    const h = hotel();
    h.book("Early", "2027-03-10", "2027-03-11", { hold: true });
    h.clock.at += 1000;
    h.book("Late", "2027-03-11", "2027-03-12", { hold: true });
    h.book("Both", "2027-03-10", "2027-03-12", { waitlist: true });
    h.book("One", "2027-03-10", "2027-03-11", { waitlist: true });
    h.restart(30 * 60_000);
    // "Early" ran out first. "Both" did not fit yet, so "One" got that night.
    assert.deepEqual(h.statuses(), { Early: "expired", Late: "expired", Both: "waiting", One: "confirmed" });
  });

  test("frees holds that run out in the same moment together", () => {
    const h = hotel();
    h.book("X", "2027-03-10", "2027-03-11", { hold: true });
    h.book("Y", "2027-03-11", "2027-03-12", { hold: true });
    h.book("Both", "2027-03-10", "2027-03-12", { waitlist: true });
    h.book("One", "2027-03-10", "2027-03-11", { waitlist: true });
    h.clock.at += 600_000;
    assert.deepEqual(h.statuses(), { X: "expired", Y: "expired", Both: "confirmed", One: "waiting" });
  });

  test("never confirms a stay whose check-in has passed", () => {
    const h = hotel();
    const a = h.book("A", "2027-03-01", "2027-03-05");
    h.book("W", "2027-03-01", "2027-03-02", { waitlist: true });
    h.book("Tomorrow", "2027-03-02", "2027-03-03", { waitlist: true });
    h.clock.at += DAY;
    h.store.cancel(a.id);
    assert.deepEqual(h.statuses(), { A: "cancelled", W: "waiting", Tomorrow: "confirmed" });
  });

  test("judges 'before today' by the day the hold ran out, not the day the app woke up", () => {
    const h = hotel({ start: Date.parse("2027-03-01T23:45:00Z") });
    h.book("Holder", "2027-03-01", "2027-03-02", { hold: true });
    h.book("W", "2027-03-01", "2027-03-02", { waitlist: true });
    h.restart(4 * DAY);
    assert.deepEqual(h.statuses(), { Holder: "expired", W: "confirmed" });

    const late = hotel({ start: Date.parse("2027-03-01T23:55:00Z") });
    late.book("Holder", "2027-03-01", "2027-03-02", { hold: true });
    late.book("W", "2027-03-01", "2027-03-02", { waitlist: true });
    late.clock.at += 4 * DAY;
    assert.deepEqual(late.statuses(), { Holder: "expired", W: "waiting" });
  });
});
