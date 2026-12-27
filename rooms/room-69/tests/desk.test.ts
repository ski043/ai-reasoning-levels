import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { addDays, dateAt } from "../lib/booking/dates.ts";
import { openBookingDesk, type Booking } from "../lib/booking/desk.ts";
import { Refusal } from "../lib/booking/refusal.ts";
import { ROOM } from "../lib/booking/room.ts";

const PRICE = ROOM.pricePerNight;
const START = Date.parse("2027-01-10T12:00:00.000Z");

function deskAt(time = START, holdSeconds = 600) {
  const clock = { time };
  const desk = openBookingDesk({ file: ":memory:", holdSeconds, now: () => clock.time });
  const book = (checkIn: string, checkOut: string, extra = {}) =>
    desk.create({ guestName: "Ada", checkIn, checkOut, ...extra });
  return { clock, desk, book };
}

function refused(status: number, work: () => unknown) {
  assert.throws(work, (error) => {
    assert.ok(error instanceof Refusal, String(error));
    assert.equal(error.status, status);
    assert.ok(error.message.length > 5);
    return true;
  });
}

test("books a stay and leaves the check-out day free", () => {
  const { desk, book } = deskAt();
  const booking = book("2027-03-01", "2027-03-04", { guestName: "  Ada Lovelace  ", totalPrice: 1 });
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
  assert.deepEqual(
    desk.availability("2027-02-28", "2027-03-05").map((night) => night.available),
    [true, false, false, false, true],
  );
  refused(409, () => book("2027-03-03", "2027-03-05"));
  assert.equal(book("2027-03-04", "2027-03-05").status, "confirmed");
  assert.equal(book("2027-02-28", "2027-03-01").status, "confirmed");
});

test("rejects invalid requests", () => {
  const { desk, book } = deskAt();
  const good = { guestName: "Ada", checkIn: "2027-03-01", checkOut: "2027-03-02" };
  const bad: unknown[] = [
    null, [], "text", 5, {},
    { ...good, guestName: undefined }, { ...good, guestName: 5 }, { ...good, guestName: "" },
    { ...good, guestName: "   " }, { ...good, guestName: "x".repeat(101) },
    { ...good, checkIn: undefined }, { ...good, checkOut: undefined }, { ...good, checkIn: 20270301 },
    { ...good, checkIn: "2027-3-1" }, { ...good, checkIn: "2027-02-29", checkOut: "2027-03-01" },
    { ...good, checkIn: "2027-02-30" }, { ...good, checkIn: "2027-13-01" }, { ...good, checkIn: "2027-03-01T00:00:00Z" },
    { ...good, checkIn: " 2027-03-01" }, { ...good, checkOut: "2027-03-32" },
    { ...good, checkOut: "2027-03-01" }, { ...good, checkOut: "2027-02-28" },
    { ...good, checkOut: "2027-04-01" }, // 31 nights
    { ...good, checkIn: "2027-01-09", checkOut: "2027-01-11" }, // starts yesterday
    { ...good, hold: "true" }, { ...good, hold: 1 }, { ...good, waitlist: "no" }, { ...good, waitlist: null },
    { ...good, hold: true, waitlist: true },
  ];
  for (const body of bad) refused(400, () => desk.create(body));
  assert.equal(desk.list().length, 0);

  assert.equal(book("2027-01-10", "2027-01-11").status, "confirmed"); // today is fine
  assert.equal(book("2027-03-01", "2027-03-31").totalPrice, 30 * PRICE);
  assert.equal(book("2028-02-29", "2028-03-01").status, "confirmed"); // leap day
  assert.equal(book("2027-05-01", "2027-05-02", { guestName: `  ${"😀".repeat(100)} ` }).guestName.length, 200);
  assert.equal(book("2027-05-02", "2027-05-03", { hold: false, waitlist: false }).status, "confirmed");
});

test("a hold takes its nights until the moment it runs out", () => {
  const { clock, desk, book } = deskAt();
  const hold = book("2027-03-01", "2027-03-03", { hold: true });
  assert.equal(hold.status, "held");
  assert.equal(hold.holdExpiresAt, "2027-01-10T12:10:00.000Z");
  refused(409, () => book("2027-03-02", "2027-03-04"));
  refused(409, () => book("2027-03-02", "2027-03-04", { hold: true }));

  clock.time += 599_999;
  assert.equal(desk.get(hold.id).status, "held");
  clock.time += 1;
  const expired = desk.get(hold.id);
  assert.deepEqual(
    [expired.status, expired.holdExpiresAt, expired.refundAmount],
    ["expired", null, 0],
  );
  assert.ok(desk.availability("2027-03-01", "2027-03-03").every((night) => night.available));
  refused(409, () => desk.confirm(hold.id));
  refused(409, () => desk.cancel(hold.id));
  refused(409, () => desk.move(hold.id, { checkIn: "2027-03-01", checkOut: "2027-03-02" }));
  assert.equal(book("2027-03-01", "2027-03-03").status, "confirmed");
});

test("confirming", () => {
  const { clock, desk, book } = deskAt();
  const hold = book("2027-03-01", "2027-03-03", { hold: true });
  const confirmed = desk.confirm(hold.id);
  assert.deepEqual(confirmed, { ...hold, status: "confirmed", holdExpiresAt: null });
  assert.deepEqual(desk.confirm(hold.id), confirmed);
  clock.time += 3_600_000;
  assert.equal(desk.get(hold.id).status, "confirmed");
  const waiting = book("2027-03-01", "2027-03-02", { waitlist: true });
  refused(409, () => desk.confirm(waiting.id));
  desk.cancel(waiting.id);
  refused(409, () => desk.confirm(waiting.id));
  refused(404, () => desk.confirm("nobody"));
});

test("moving a booking", () => {
  const { desk, book } = deskAt();
  const mine = book("2027-03-01", "2027-03-05");
  const other = book("2027-03-10", "2027-03-12");
  const moved = desk.move(mine.id, { checkIn: "2027-03-03", checkOut: "2027-03-10", totalPrice: 1, guestName: "Eve" });
  assert.deepEqual(moved, { ...mine, checkIn: "2027-03-03", checkOut: "2027-03-10", totalPrice: 7 * PRICE });
  assert.deepEqual(
    desk.availability("2027-03-01", "2027-03-13").map((night) => Number(night.available)),
    [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  );
  refused(409, () => desk.move(mine.id, { checkIn: "2027-03-08", checkOut: "2027-03-11" }));
  assert.deepEqual(desk.get(mine.id), moved);
  for (const body of [{}, { checkIn: "2027-03-08" }, { checkOut: "2027-03-08" }, null,
    { checkIn: "2027-01-01", checkOut: "2027-01-12" }, { checkIn: "2027-04-01", checkOut: "2027-05-02" }]) {
    refused(400, () => desk.move(mine.id, body));
  }
  refused(404, () => desk.move("nobody", { checkIn: "2027-03-08", checkOut: "2027-03-11" }));
  assert.deepEqual(desk.move(mine.id, { checkIn: "2027-03-03", checkOut: "2027-03-10" }), moved);

  desk.cancel(other.id);
  refused(409, () => desk.move(other.id, { checkIn: "2027-04-08", checkOut: "2027-04-11" }));
  const hold = book("2027-06-01", "2027-06-02", { hold: true });
  refused(409, () => desk.move(hold.id, { checkIn: "2027-06-02", checkOut: "2027-06-03" }));
});

test("refunds depend on the days until check-in", () => {
  const today = "2027-01-10";
  for (const [days, nights, refund] of [
    [30, 1, PRICE], [7, 3, 3 * PRICE], [6, 1, Math.floor(PRICE / 2)], [2, 3, Math.floor((3 * PRICE) / 2)],
    [1, 2, 0], [0, 2, 0],
  ]) {
    for (const time of ["00:00:00.000", "23:59:59.999"]) {
      const { desk, book } = deskAt(Date.parse(`${today}T${time}Z`));
      const booking = book(addDays(today, days), addDays(today, days + nights));
      const cancelled = desk.cancel(booking.id);
      assert.deepEqual(cancelled, { ...booking, status: "cancelled", refundAmount: refund });
      assert.deepEqual(desk.cancel(booking.id), cancelled);
      assert.equal(book(booking.checkIn, booking.checkOut).status, "confirmed");
    }
  }
  const { clock, desk, book } = deskAt();
  const running = book("2027-01-10", "2027-01-20");
  clock.time += 3 * 86_400_000;
  assert.equal(desk.cancel(running.id).refundAmount, 0); // already checked in
  const hold = book("2027-03-01", "2027-03-02", { hold: true });
  assert.equal(desk.cancel(hold.id).refundAmount, 0);
  refused(404, () => desk.cancel("nobody"));
});

test("the waiting list is served in order, skipping guests who still do not fit", () => {
  const { desk, book } = deskAt();
  const first = book("2027-03-01", "2027-03-03");
  const second = book("2027-03-03", "2027-03-05");
  const long = book("2027-03-01", "2027-03-05", { waitlist: true });
  const short = book("2027-03-02", "2027-03-03", { waitlist: true });
  const late = book("2027-03-01", "2027-03-03", { waitlist: true });
  assert.ok([long, short, late].every((b) => b.status === "waiting" && b.holdExpiresAt === null));
  assert.equal(long.totalPrice, 4 * PRICE);

  desk.cancel(first.id);
  assert.deepEqual([long, short, late].map((b) => desk.get(b.id).status), ["waiting", "confirmed", "waiting"]);
  refused(409, () => book("2027-03-02", "2027-03-03"));
  desk.cancel(second.id);
  assert.equal(desk.get(long.id).status, "waiting");
  desk.cancel(short.id);
  assert.deepEqual([long, late].map((b) => desk.get(b.id).status), ["confirmed", "waiting"]);
  assert.equal(book("2027-04-01", "2027-04-02", { waitlist: true }).status, "confirmed");
});

test("moving away serves the waiting list with the old nights only", () => {
  const { desk, book } = deskAt();
  const mine = book("2027-03-01", "2027-03-04");
  const a = book("2027-03-03", "2027-03-04", { waitlist: true });
  const b = book("2027-03-01", "2027-03-02", { waitlist: true });
  desk.move(mine.id, { checkIn: "2027-03-02", checkOut: "2027-03-05" });
  assert.deepEqual([a, b].map((x) => desk.get(x.id).status), ["waiting", "confirmed"]);
});

test("late holds settle as if each had been handled at its own moment", () => {
  const { clock, desk, book } = deskAt();
  const one = book("2027-03-01", "2027-03-02", { hold: true });
  clock.time += 1000;
  const two = book("2027-03-02", "2027-03-03", { hold: true });
  const both = book("2027-03-01", "2027-03-03", { waitlist: true });
  const early = book("2027-03-01", "2027-03-02", { waitlist: true });
  clock.time += 86_400_000;
  assert.deepEqual(
    [one, two, both, early].map((b) => desk.get(b.id).status),
    // The first hold ends alone, so its night goes to the guest who fits right then.
    ["expired", "expired", "waiting", "confirmed"],
  );
});

test("holds that end at the same moment free their nights together", () => {
  const { clock, desk, book } = deskAt();
  book("2027-03-01", "2027-03-02", { hold: true });
  book("2027-03-02", "2027-03-03", { hold: true });
  const both = book("2027-03-01", "2027-03-03", { waitlist: true });
  const early = book("2027-03-01", "2027-03-02", { waitlist: true });
  clock.time += 600_000;
  assert.deepEqual([both, early].map((b) => desk.get(b.id).status), ["confirmed", "waiting"]);
});

test("a waiting stay that has begun is never confirmed, judged by the day the nights became free", () => {
  const { clock, desk, book } = deskAt(Date.parse("2027-01-10T23:55:00.000Z"));
  book("2027-01-10", "2027-01-12", { hold: true }); // ends at 00:05 the next day
  const tooLate = book("2027-01-10", "2027-01-12", { waitlist: true });
  const inTime = book("2027-01-11", "2027-01-12", { waitlist: true });
  clock.time += 3 * 86_400_000;
  assert.deepEqual([tooLate, inTime].map((b) => desk.get(b.id).status), ["waiting", "confirmed"]);

  const again = deskAt(Date.parse("2027-01-10T23:45:00.000Z"));
  again.book("2027-01-10", "2027-01-12", { hold: true }); // ends at 23:55, still the same day
  const justInTime = again.book("2027-01-10", "2027-01-12", { waitlist: true });
  again.clock.time += 3 * 86_400_000;
  assert.equal(again.desk.get(justInTime.id).status, "confirmed");
});

test("everything is still there after reopening, and holds keep their end", () => {
  const folder = mkdtempSync(join(tmpdir(), "desk-"));
  try {
    const clock = { time: START };
    const open = () => openBookingDesk({ file: join(folder, "b.sqlite"), holdSeconds: 600, now: () => clock.time });
    let desk = open();
    const guest = { guestName: "Ada", checkIn: "2027-03-01", checkOut: "2027-03-02" };
    const hold = desk.create({ ...guest, hold: true });
    const waiting = desk.create({ ...guest, waitlist: true });
    const before = desk.list();
    desk.close();
    clock.time += 300_000;
    desk = open();
    assert.deepEqual(desk.list(), before);
    assert.equal(desk.get(hold.id).holdExpiresAt, hold.holdExpiresAt);
    desk.close();
    clock.time += 300_000;
    desk = open();
    assert.deepEqual([hold, waiting].map((b) => desk.get(b.id).status), ["expired", "confirmed"]);
    desk.close();
  } finally {
    rmSync(folder, { recursive: true });
  }
});

/**
 * The rules of SPEC.md again, written as plainly as possible: every millisecond at
 * which a hold ends is visited in turn. Random days at the desk must agree with it.
 */
function plainModel(holdMs: number) {
  type Entry = Booking & { end: number };
  const entries: Entry[] = [];
  const nights = (b: { checkIn: string; checkOut: string }) => {
    const list: string[] = [];
    for (let day = b.checkIn; day < b.checkOut; day = addDays(day, 1)) list.push(day);
    return list;
  };
  const takes = (b: Entry) => b.status === "held" || b.status === "confirmed";
  const free = (stay: { checkIn: string; checkOut: string }, except?: Entry) =>
    nights(stay).every((night) => !entries.some((b) => b !== except && takes(b) && nights(b).includes(night)));
  const serve = (time: number) => {
    for (const b of entries) {
      if (b.status === "waiting" && b.checkIn >= dateAt(time) && free(b)) b.status = "confirmed";
    }
  };
  const advance = (now: number) => {
    const ends = [...new Set(entries.filter((b) => b.status === "held" && b.end <= now).map((b) => b.end))];
    for (const end of ends.sort((a, b) => a - b)) {
      for (const b of entries) if (b.status === "held" && b.end === end) { b.status = "expired"; b.holdExpiresAt = null; }
      serve(end);
    }
  };
  const days = (now: number, date: string) => (Date.parse(date) - Date.parse(dateAt(now))) / 86_400_000;
  return {
    entries,
    advance,
    create(now: number, request: { checkIn: string; checkOut: string; hold: boolean; waitlist: boolean }) {
      advance(now);
      const ok = free(request);
      if (!ok && !request.waitlist) return 409;
      entries.push({
        id: "", guestName: "Ada", checkIn: request.checkIn, checkOut: request.checkOut,
        totalPrice: nights(request).length * PRICE, status: ok ? (request.hold ? "held" : "confirmed") : "waiting",
        holdExpiresAt: ok && request.hold ? new Date(now + holdMs).toISOString() : null, refundAmount: 0, end: now + holdMs,
      });
      return 201;
    },
    confirm(now: number, b: Entry) {
      advance(now);
      if (b.status === "confirmed") return 200;
      if (b.status !== "held") return 409;
      b.status = "confirmed";
      b.holdExpiresAt = null;
      return 200;
    },
    move(now: number, b: Entry, stay: { checkIn: string; checkOut: string }) {
      advance(now);
      if (b.status !== "confirmed" || !free(stay, b)) return 409;
      Object.assign(b, stay, { totalPrice: nights(stay).length * PRICE });
      serve(now);
      return 200;
    },
    cancel(now: number, b: Entry) {
      advance(now);
      if (b.status === "cancelled") return 200;
      if (b.status === "expired") return 409;
      if (b.status === "confirmed") {
        const left = days(now, b.checkIn);
        b.refundAmount = left >= 7 ? b.totalPrice : left >= 2 ? Math.floor(b.totalPrice / 2) : 0;
      }
      b.status = "cancelled";
      b.holdExpiresAt = null;
      serve(now);
      return 200;
    },
  };
}

test("random days at the desk agree with a plain model of the rules", () => {
  let seed = 20261231;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 0x80000000) * n);
  };
  const seen = new Set<string>();
  for (let day = 0; day < 250; day++) {
    const holdMs = [1000, 60_000, 43_200_000][random(3)];
    const { clock, desk } = deskAt(START + random(86_400_000), holdMs / 1000);
    const model = plainModel(holdMs);
    const ids: string[] = [];
    for (let step = 0; step < 60; step++) {
      clock.time += random(4) === 0 ? 0 : random([500, 30_000, 20_000_000][random(3)]);
      const checkIn = addDays(dateAt(clock.time), random(12));
      const stay = { checkIn, checkOut: addDays(checkIn, 1 + random(4)) };
      const kind = random(10);
      const index = random(ids.length);
      const status = (work: () => unknown, success: number) => {
        try {
          work();
          return success;
        } catch (error) {
          if (error instanceof Refusal) return error.status;
          throw error;
        }
      };
      if (kind < 6 || ids.length === 0) {
        const flag = random(3);
        const request = { ...stay, hold: flag === 1, waitlist: flag === 2 };
        const expected = model.create(clock.time, request);
        assert.equal(status(() => ids.push(desk.create({ guestName: "Ada", ...request }).id), 201), expected);
      } else if (kind < 7) {
        const expected = model.confirm(clock.time, model.entries[index]);
        assert.equal(status(() => desk.confirm(ids[index]), 200), expected);
      } else if (kind < 8) {
        const expected = model.move(clock.time, model.entries[index], stay);
        assert.equal(status(() => desk.move(ids[index], stay), 200), expected);
      } else {
        const expected = model.cancel(clock.time, model.entries[index]);
        assert.equal(status(() => desk.cancel(ids[index]), 200), expected);
      }
      if (random(3) > 0) continue; // Sometimes nobody looks for a while.
      model.advance(clock.time);
      const expected = model.entries.map(({ end: _end, ...booking }, i) => ({ ...booking, id: ids[i] }));
      assert.deepEqual(desk.list(), expected);
      for (const booking of expected) seen.add(booking.status);
      const from = addDays(dateAt(clock.time), -3);
      for (const night of desk.availability(from, addDays(from, 25))) {
        const taken = expected.filter(
          (b) => ["held", "confirmed"].includes(b.status) && b.checkIn <= night.date && night.date < b.checkOut,
        );
        assert.ok(taken.length <= 1);
        assert.equal(night.available, taken.length === 0);
      }
    }
    desk.close();
  }
  assert.equal(seen.size, 5);
});
