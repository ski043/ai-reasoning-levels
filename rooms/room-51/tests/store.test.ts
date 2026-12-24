import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { daysBetween, eachNight, isRealDate, utcDate } from "../lib/booking/dates.ts";
import { BookingError } from "../lib/booking/errors.ts";
import { ROOM } from "../lib/booking/room.ts";
import { BookingStore, refundFor } from "../lib/booking/store.ts";
import type { Booking } from "../lib/booking/types.ts";
import { parseNewBooking, parseRange, parseStay } from "../lib/booking/validate.ts";

const DAY = 86_400_000;
const START = Date.parse("2027-01-10T12:00:00.000Z");

let now = START;
let folder: string;
let store: BookingStore;

const open = () => new BookingStore(path.join(folder, "bookings.sqlite"), () => now);
const ask = (guestName: string, checkIn: string, checkOut: string, extra: object = {}) =>
  store.create(parseNewBooking({ guestName, checkIn, checkOut, ...extra }));
const statusOf = (booking: Booking) => store.get(booking.id).status;
const rejects = (status: number, work: () => unknown) =>
  assert.throws(work, (error) => error instanceof BookingError && error.status === status && error.message.length > 0);

beforeEach(() => {
  now = START;
  process.env.HOLD_SECONDS = "600";
  folder = mkdtempSync(path.join(tmpdir(), "room-51-"));
  store = open();
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true, force: true });
});

describe("dates", () => {
  test("only real calendar dates are accepted", () => {
    for (const good of ["2027-01-01", "2028-02-29", "2027-12-31"]) assert.ok(isRealDate(good), good);
    for (const bad of ["2027-02-29", "2027-02-30", "2027-13-01", "2027-00-10", "2027-1-1", "27-01-01", "2027-01-01T00:00", " 2027-01-01", "", null, 20270101])
      assert.ok(!isRealDate(bad), String(bad));
  });
});

describe("validation", () => {
  const valid = { guestName: "Ada", checkIn: "2027-03-01", checkOut: "2027-03-04" };
  test("names are trimmed and measured in characters", () => {
    assert.equal(parseNewBooking({ ...valid, guestName: "  Ada  " }).guestName, "Ada");
    assert.equal(parseNewBooking({ ...valid, guestName: ` ${"a".repeat(100)} ` }).guestName.length, 100);
    assert.equal([...parseNewBooking({ ...valid, guestName: "🐭".repeat(100) }).guestName].length, 100);
    for (const guestName of ["", "   ", "a".repeat(101), 5, null, undefined, ["Ada"]]) rejects(400, () => parseNewBooking({ ...valid, guestName }));
  });
  test("stays are 1 to 30 nights", () => {
    assert.ok(parseStay({ checkIn: "2027-03-01", checkOut: "2027-03-02" }));
    assert.ok(parseStay({ checkIn: "2027-03-01", checkOut: "2027-03-31" }));
    for (const checkOut of ["2027-03-01", "2027-02-28", "2027-04-01", "nope", undefined]) rejects(400, () => parseStay({ checkIn: "2027-03-01", checkOut }));
  });
  test("flags are booleans and exclude each other", () => {
    for (const extra of [{ hold: "true" }, { hold: 1 }, { waitlist: null }, { hold: true, waitlist: true }]) rejects(400, () => parseNewBooking({ ...valid, ...extra }));
    assert.ok(parseNewBooking({ ...valid, hold: true, waitlist: false }));
  });
  test("bodies must be objects", () => {
    for (const body of [null, [], "x", 3]) rejects(400, () => parseNewBooking(body));
  });
  test("availability ranges", () => {
    assert.ok(parseRange("2027-03-01", "2027-03-01"));
    for (const [from, to] of [[null, "2027-03-01"], ["2027-03-01", null], ["2027-03-02", "2027-03-01"], ["2027-02-30", "2027-03-01"], ["0001-01-01", "9999-01-01"]] as const)
      rejects(400, () => parseRange(from, to));
  });
});

describe("bookings", () => {
  test("one guest per night, and the check-out day is free", () => {
    const first = ask("Ada", "2027-03-01", "2027-03-04");
    assert.deepEqual({ ...first, id: "" }, { id: "", guestName: "Ada", checkIn: "2027-03-01", checkOut: "2027-03-04", totalPrice: 3 * ROOM.pricePerNight, status: "confirmed", holdExpiresAt: null, refundAmount: 0 });
    rejects(409, () => ask("Bob", "2027-03-03", "2027-03-05"));
    rejects(409, () => ask("Bob", "2027-02-20", "2027-03-10", { hold: true }));
    assert.equal(ask("Bob", "2027-03-04", "2027-03-05").status, "confirmed");
    assert.equal(ask("Cy", "2027-02-27", "2027-03-01").status, "confirmed");
    assert.deepEqual(store.availability("2027-02-26", "2027-03-07").map((night) => night.available), [true, false, false, false, false, false, false, true, true]);
    assert.deepEqual(store.list().map((booking) => booking.guestName), ["Ada", "Bob", "Cy"]);
  });
  test("check-in may be today but not yesterday", () => {
    assert.equal(ask("Ada", "2027-01-10", "2027-01-11").status, "confirmed");
    rejects(400, () => ask("Ada", "2027-01-09", "2027-01-10"));
  });
  test("unknown bookings are 404", () => {
    for (const work of [() => store.get("x"), () => store.confirm("x"), () => store.cancel("x"), () => store.move("x", { checkIn: "2027-03-01", checkOut: "2027-03-02" })]) rejects(404, work);
  });
  test("moving keeps the id, may overlap itself, and fails without side effects", () => {
    const ada = ask("Ada", "2027-03-01", "2027-03-04");
    ask("Bob", "2027-03-06", "2027-03-08");
    const moved = store.move(ada.id, { checkIn: "2027-03-02", checkOut: "2027-03-06" });
    assert.deepEqual([moved.id, moved.checkIn, moved.checkOut, moved.totalPrice], [ada.id, "2027-03-02", "2027-03-06", 4 * ROOM.pricePerNight]);
    rejects(409, () => store.move(ada.id, { checkIn: "2027-03-03", checkOut: "2027-03-07" }));
    assert.deepEqual(store.get(ada.id), moved);
    rejects(400, () => store.move(ada.id, { checkIn: "2027-01-01", checkOut: "2027-01-04" }));
    const held = ask("Cy", "2027-04-01", "2027-04-02", { hold: true });
    rejects(409, () => store.move(held.id, { checkIn: "2027-04-03", checkOut: "2027-04-04" }));
    store.cancel(ada.id);
    rejects(409, () => store.move(ada.id, { checkIn: "2027-05-03", checkOut: "2027-05-04" }));
  });
  test("refund rules", () => {
    for (const [checkIn, refund] of [["2027-01-17", 999], ["2027-01-16", 499], ["2027-01-12", 499], ["2027-01-11", 0], ["2027-01-10", 0], ["2027-01-05", 0]] as const)
      assert.equal(refundFor(999, checkIn, "2027-01-10"), refund, checkIn);
  });
  test("cancelling twice changes nothing the second time", () => {
    const ada = ask("Ada", "2027-01-16", "2027-01-17");
    const cancelled = store.cancel(ada.id);
    assert.deepEqual([cancelled.status, cancelled.refundAmount], ["cancelled", ROOM.pricePerNight / 2]);
    now += 5 * DAY;
    assert.deepEqual(store.cancel(ada.id), cancelled);
    rejects(409, () => store.confirm(ada.id));
  });
});

describe("holds", () => {
  test("run out exactly at holdExpiresAt", () => {
    const held = ask("Ada", "2027-03-01", "2027-03-02", { hold: true });
    assert.equal(held.holdExpiresAt, new Date(START + 600_000).toISOString());
    now = START + 599_999;
    assert.equal(statusOf(held), "held");
    now = START + 600_000;
    assert.deepEqual([store.get(held.id).status, store.get(held.id).holdExpiresAt, store.get(held.id).refundAmount], ["expired", null, 0]);
    assert.ok(store.availability("2027-03-01", "2027-03-02")[0].available);
    rejects(409, () => store.confirm(held.id));
    rejects(409, () => store.cancel(held.id));
  });
  test("confirming is final and repeatable, cancelling a hold refunds nothing", () => {
    const held = ask("Ada", "2027-03-01", "2027-03-02", { hold: true });
    const confirmed = store.confirm(held.id);
    assert.deepEqual([confirmed.status, confirmed.holdExpiresAt], ["confirmed", null]);
    now += DAY;
    assert.deepEqual(store.confirm(held.id), confirmed);
    const other = store.cancel(ask("Bob", "2027-04-01", "2027-04-02", { hold: true }).id);
    assert.deepEqual([other.status, other.holdExpiresAt, other.refundAmount], ["cancelled", null, 0]);
  });
  test("a restart neither extends nor forgets a hold", () => {
    const held = ask("Ada", "2027-03-01", "2027-03-02", { hold: true });
    const waiting = ask("Bob", "2027-03-01", "2027-03-02", { waitlist: true });
    store.close();
    now += 300_000;
    store = open();
    assert.deepEqual(store.get(held.id), held);
    store.close();
    now += DAY;
    store = open();
    assert.deepEqual([statusOf(held), statusOf(waiting)], ["expired", "confirmed"]);
  });
});

describe("waiting list", () => {
  test("a waitlist request is confirmed at once when the room is free", () => {
    assert.equal(ask("Ada", "2027-03-01", "2027-03-02", { waitlist: true }).status, "confirmed");
  });
  test("is served oldest first and skips those that do not fit", () => {
    const ada = ask("Ada", "2027-03-01", "2027-03-05");
    ask("Zed", "2027-03-05", "2027-03-06");
    const tooLong = ask("Bob", "2027-03-01", "2027-03-06", { waitlist: true });
    const first = ask("Cy", "2027-03-02", "2027-03-04", { waitlist: true });
    const second = ask("Di", "2027-03-03", "2027-03-05", { waitlist: true });
    const third = ask("Ed", "2027-03-04", "2027-03-05", { waitlist: true });
    store.cancel(ada.id);
    assert.deepEqual([tooLong, first, second, third].map(statusOf), ["waiting", "confirmed", "waiting", "confirmed"]);
    rejects(409, () => store.confirm(tooLong.id));
    assert.equal(store.cancel(tooLong.id).status, "cancelled");
  });
  test("is served when a booking moves away", () => {
    const ada = ask("Ada", "2027-03-01", "2027-03-03");
    const bob = ask("Bob", "2027-03-01", "2027-03-02", { waitlist: true });
    store.move(ada.id, { checkIn: "2027-03-02", checkOut: "2027-03-04" });
    assert.equal(statusOf(bob), "confirmed");
  });
  test("a new guest cannot overtake a waiting guest when a hold runs out", () => {
    ask("Ada", "2027-03-01", "2027-03-02", { hold: true });
    const bob = ask("Bob", "2027-03-01", "2027-03-02", { waitlist: true });
    now += 600_000;
    rejects(409, () => ask("Cy", "2027-03-01", "2027-03-02"));
    assert.equal(statusOf(bob), "confirmed");
  });
  test("a past stay is never confirmed, judged at the moment the nights became free", () => {
    const evening = Date.parse("2027-01-10T23:55:00.000Z");
    now = evening;
    ask("Ada", "2027-01-10", "2027-01-12", { hold: true }); // runs out at 00:05 on the 11th
    const late = ask("Bob", "2027-01-10", "2027-01-11", { waitlist: true });
    const fine = ask("Cy", "2027-01-11", "2027-01-12", { waitlist: true });
    now = evening + 600_000;
    assert.deepEqual([statusOf(late), statusOf(fine)], ["waiting", "confirmed"]);
  });
  test("a hold that ran out yesterday serves yesterday's waiting list, even if nobody asked until today", () => {
    ask("Ada", "2027-01-10", "2027-01-11", { hold: true });
    const bob = ask("Bob", "2027-01-10", "2027-01-11", { waitlist: true });
    now += 3 * DAY;
    assert.equal(statusOf(bob), "confirmed");
  });
  test("holds that run out at different times are handled one by one", () => {
    ask("A", "2027-03-01", "2027-03-02", { hold: true });
    now += 1000;
    ask("B", "2027-03-02", "2027-03-03", { hold: true });
    const both = ask("Both", "2027-03-01", "2027-03-03", { waitlist: true });
    const single = ask("Single", "2027-03-01", "2027-03-02", { waitlist: true });
    now += DAY;
    // When A ran out, B was still held, so only the single night could be given away.
    assert.deepEqual([statusOf(both), statusOf(single)], ["waiting", "confirmed"]);
  });
  test("holds that run out at the same instant free their nights together", () => {
    ask("A", "2027-03-01", "2027-03-02", { hold: true });
    ask("B", "2027-03-02", "2027-03-03", { hold: true });
    const both = ask("Both", "2027-03-01", "2027-03-03", { waitlist: true });
    const single = ask("Single", "2027-03-01", "2027-03-02", { waitlist: true });
    now += DAY;
    assert.deepEqual([statusOf(both), statusOf(single)], ["confirmed", "waiting"]);
  });
});

/** A slow, obvious model of SPEC.md that steps through every hold expiry. It shares no code with the store's rules. */
class Model {
  bookings: (Omit<Booking, "holdExpiresAt" | "id"> & { expires: number | null })[] = [];
  taken(from: string, to: string, except?: object) {
    return eachNight(from, to).some((night) =>
      this.bookings.some((b) => b !== except && (b.status === "held" || b.status === "confirmed") && b.checkIn <= night && night < b.checkOut),
    );
  }
  serve(at: number) {
    for (const b of this.bookings)
      if (b.status === "waiting" && b.checkIn >= utcDate(at) && !this.taken(b.checkIn, b.checkOut)) b.status = "confirmed";
  }
  settle(until: number) {
    const times = [...new Set(this.bookings.filter((b) => b.expires !== null && b.expires <= until).map((b) => b.expires as number))].sort((a, b) => a - b);
    for (const at of times) {
      for (const b of this.bookings) if (b.expires === at) Object.assign(b, { status: "expired", expires: null });
      this.serve(at);
    }
  }
}

function runRandomHistory(seed: number) {
  let state = seed;
  const random = (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
  const model = new Model();
  const ids: string[] = [];
  const first = Date.parse("2027-01-10T00:00:00.000Z");
  for (let step = 0; step < 70; step++) {
    now += [0, 1000, 60_000, 599_000, 600_000, 5 * 3_600_000, 20 * 3_600_000][random(7)];
    if (random(12) === 0) {
      store.close();
      store = open();
    }
    model.settle(now);
    const today = utcDate(now);
    const checkIn = utcDate(first + (daysBetween("2027-01-10", today) + random(14) - 1) * DAY);
    const checkOut = utcDate(Date.parse(`${checkIn}T00:00:00Z`) + (1 + random(5)) * DAY);
    const totalPrice = daysBetween(checkIn, checkOut) * ROOM.pricePerNight;
    const target = ids.length ? random(ids.length) : -1;
    let expected = 200;
    let work: () => unknown;
    switch (target < 0 ? 0 : random(6)) {
      case 0: case 1: case 2: {
        const kind = random(3);
        const taken = model.taken(checkIn, checkOut);
        if (checkIn < today) expected = 400;
        else if (taken && kind !== 2) expected = 409;
        else {
          const status = taken ? "waiting" : kind === 1 ? "held" : "confirmed";
          model.bookings.push({ guestName: `G${step}`, checkIn, checkOut, totalPrice, status, expires: status === "held" ? now + 600_000 : null, refundAmount: 0 });
        }
        work = () => ids.push(ask(`G${step}`, checkIn, checkOut, { hold: kind === 1, waitlist: kind === 2 }).id);
        break;
      }
      case 3: {
        const b = model.bookings[target];
        if (b.status === "held") Object.assign(b, { status: "confirmed", expires: null });
        else if (b.status !== "confirmed") expected = 409;
        work = () => store.confirm(ids[target]);
        break;
      }
      case 4: {
        const b = model.bookings[target];
        if (checkIn < today) expected = 400;
        else if (b.status !== "confirmed" || model.taken(checkIn, checkOut, b)) expected = 409;
        else {
          Object.assign(b, { checkIn, checkOut, totalPrice });
          model.serve(now);
        }
        work = () => store.move(ids[target], parseStay({ checkIn, checkOut }));
        break;
      }
      default: {
        const b = model.bookings[target];
        if (b.status === "expired") expected = 409;
        else if (b.status !== "cancelled") {
          const days = daysBetween(today, b.checkIn);
          if (b.status === "confirmed") b.refundAmount = days >= 7 ? b.totalPrice : days >= 2 ? Math.floor(b.totalPrice / 2) : 0;
          Object.assign(b, { status: "cancelled", expires: null });
          model.serve(now);
        }
        work = () => store.cancel(ids[target]);
      }
    }
    if (expected === 200) work();
    else rejects(expected, work);
    assert.deepEqual(
      store.list().map(({ id: _id, holdExpiresAt, ...rest }) => ({ ...rest, expires: holdExpiresAt && Date.parse(holdExpiresAt) })),
      model.bookings.map((b) => ({ ...b })),
      `seed ${seed}, step ${step}`,
    );
    const nights = store.availability("2027-01-05", "2027-03-20");
    for (const night of nights) assert.equal(night.available, !model.taken(night.date, utcDate(Date.parse(`${night.date}T00:00:00Z`) + DAY)), night.date);
  }
}

describe("random histories match a simple model of the spec", () => {
  for (let seed = 1; seed <= 40; seed++) test(`history ${seed}`, () => runRandomHistory(seed * 7919));
});
