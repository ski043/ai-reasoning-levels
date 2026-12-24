import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { addDays, dateAt, daysBetween, nightsBetween } from "../lib/booking/dates.ts";
import { BookingError } from "../lib/booking/errors.ts";
import { BookingStore, type Booking } from "../lib/booking/store.ts";

const PRICE = 42_000;
const HOLD_SECONDS = 600;
const folders: string[] = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** A store on a clock the test controls. `restart` closes it and opens the same folder again. */
function setup(start = "2027-03-01T12:00:00.000Z") {
  const dataDir = mkdtempSync(join(tmpdir(), "drowned-light-"));
  folders.push(dataDir);
  const clock = { time: Date.parse(start) };
  const open = () =>
    new BookingStore({
      dataDir,
      pricePerNight: PRICE,
      holdSeconds: HOLD_SECONDS,
      now: () => clock.time,
    });
  const room = { clock, store: open(), restart: () => {} };
  room.restart = () => {
    room.store.close();
    room.store = open();
  };
  return room;
}

const stay = (checkIn: string, checkOut: string, extra: object = {}) => ({
  guestName: "Ada",
  checkIn,
  checkOut,
  ...extra,
});

function refused(status: number, work: () => unknown) {
  assert.throws(work, (error) => error instanceof BookingError && error.status === status);
}

test("a hold runs out at its exact time and the oldest fitting guest gets the nights", () => {
  const { store, clock } = setup();
  const hold = store.create(stay("2027-04-01", "2027-04-03", { hold: true }));
  assert.equal(hold.status, "held");
  assert.equal(hold.holdExpiresAt, "2027-03-01T12:10:00.000Z");
  const first = store.create(stay("2027-04-02", "2027-04-04", { waitlist: true }));
  const second = store.create(stay("2027-04-01", "2027-04-03", { waitlist: true }));
  const third = store.create(stay("2027-04-01", "2027-04-02", { waitlist: true }));

  clock.time += HOLD_SECONDS * 1000 - 1;
  assert.equal(store.get(hold.id).status, "held");
  clock.time += 1;
  // The very first request after the hold ends is someone trying to grab the nights.
  refused(409, () => store.create(stay("2027-04-01", "2027-04-02")));
  assert.equal(store.get(hold.id).status, "expired");
  assert.equal(store.get(hold.id).holdExpiresAt, null);
  assert.equal(store.get(first.id).status, "confirmed");
  assert.equal(store.get(second.id).status, "waiting");
  assert.equal(store.get(third.id).status, "confirmed");
  refused(409, () => store.confirm(hold.id));
  refused(409, () => store.cancel(hold.id));
});

test("holds that ended while the app was off are replayed in order, on their own day", () => {
  const room = setup("2027-03-31T23:45:00.000Z");
  const late = room.store.create(stay("2027-04-01", "2027-04-02", { hold: true }));
  room.clock.time += 6 * 60_000;
  const early = room.store.create(stay("2027-03-31", "2027-04-01", { hold: true }));
  // `late` ends at 23:55 on the 31st, `early` at 00:01 on the 1st.
  const both = room.store.create(stay("2027-03-31", "2027-04-02", { waitlist: true }));
  const today = room.store.create(stay("2027-03-31", "2027-04-01", { waitlist: true }));
  const tomorrow = room.store.create(stay("2027-04-01", "2027-04-02", { waitlist: true }));
  room.clock.time = Date.parse("2027-05-01T00:00:00.000Z");
  room.restart();
  assert.equal(room.store.get(late.id).status, "expired");
  assert.equal(room.store.get(early.id).status, "expired");
  assert.equal(room.store.get(tomorrow.id).status, "confirmed", "was still in the future then");
  assert.equal(room.store.get(both.id).status, "waiting");
  assert.equal(room.store.get(today.id).status, "waiting", "its check-in had passed by 00:01");
});

test("holds that end at the same instant end together", () => {
  const { store, clock } = setup();
  store.create(stay("2027-04-01", "2027-04-03", { hold: true }));
  store.create(stay("2027-04-03", "2027-04-05", { hold: true }));
  const long = store.create(stay("2027-04-01", "2027-04-05", { waitlist: true }));
  const short = store.create(stay("2027-04-01", "2027-04-03", { waitlist: true }));
  clock.time += HOLD_SECONDS * 1000;
  assert.equal(store.get(long.id).status, "confirmed");
  assert.equal(store.get(short.id).status, "waiting");
});

test("moving keeps the id, may overlap itself, and frees the old nights for the waiting list", () => {
  const { store } = setup();
  const mine = store.create(stay("2027-04-01", "2027-04-04"));
  const other = store.create(stay("2027-04-06", "2027-04-08"));
  const waiting = store.create(stay("2027-04-01", "2027-04-02", { waitlist: true }));
  refused(409, () => store.move(mine.id, stay("2027-04-03", "2027-04-07")));
  assert.deepEqual(store.get(mine.id), mine);
  const moved = store.move(mine.id, { checkIn: "2027-04-02", checkOut: "2027-04-06", totalPrice: 1 });
  assert.deepEqual(moved, {
    ...mine,
    checkIn: "2027-04-02",
    checkOut: "2027-04-06",
    totalPrice: 4 * PRICE,
  });
  assert.equal(store.get(waiting.id).status, "confirmed");
  assert.deepEqual(store.get(other.id), other);
});

test("refunds follow the days left until check-in", () => {
  for (const [days, share] of [[40, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0], [-2, 0]]) {
    const { store, clock } = setup();
    const from = addDays("2027-03-01", Math.max(days, 0));
    const booking = store.create(stay(from, addDays(from, 3)));
    if (days < 0) clock.time += -days * 86_400_000;
    const cancelled = store.cancel(booking.id);
    assert.equal(cancelled.refundAmount, Math.floor(3 * PRICE * share), `${days} days`);
    assert.deepEqual(store.cancel(booking.id), cancelled);
  }
});

test("cancelling a hold or a waiting place refunds nothing", () => {
  const { store } = setup();
  const hold = store.create(stay("2027-04-01", "2027-04-03", { hold: true }));
  const waiting = store.create(stay("2027-04-01", "2027-04-03", { waitlist: true }));
  assert.equal(store.cancel(waiting.id).refundAmount, 0);
  const cancelled = store.cancel(hold.id);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.holdExpiresAt, null);
  assert.equal(cancelled.refundAmount, 0);
  assert.equal(store.get(waiting.id).status, "cancelled");
});

test("a waiting guest whose check-in has passed is never confirmed", () => {
  const { store, clock } = setup();
  const booking = store.create(stay("2027-03-01", "2027-03-05"));
  const waiting = store.create(stay("2027-03-01", "2027-03-03", { waitlist: true }));
  clock.time += 86_400_000;
  store.cancel(booking.id);
  assert.equal(store.get(waiting.id).status, "waiting");
});

/** The rules of SPEC.md written a second time, as plainly as possible, to check the store against. */
class Model {
  rows: (Omit<Booking, "totalPrice" | "holdExpiresAt"> & { until: number | null })[] = [];

  taken(except?: string) {
    const live = this.rows.filter((r) => ["held", "confirmed"].includes(r.status));
    return new Set(live.filter((r) => r.id !== except).flatMap((r) => nightsBetween(r.checkIn, r.checkOut)));
  }
  free(checkIn: string, checkOut: string, except?: string) {
    const taken = this.taken(except);
    return nightsBetween(checkIn, checkOut).every((night) => !taken.has(night));
  }
  serve(time: number) {
    for (const row of this.rows) {
      if (row.status === "waiting" && row.checkIn >= dateAt(time) && this.free(row.checkIn, row.checkOut)) {
        row.status = "confirmed";
      }
    }
  }
  /** Steps from one hold end to the next. */
  advance(now: number) {
    const ends = this.rows.flatMap((r) => (r.until !== null && r.until <= now ? [r.until] : []));
    for (const end of [...new Set(ends)].sort((a, b) => a - b)) {
      for (const row of this.rows) {
        if (row.until === end) Object.assign(row, { status: "expired", until: null });
      }
      this.serve(end);
    }
  }
}

test("thousands of random requests agree with a second implementation of the rules", () => {
  let seed = 20261224;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  for (let round = 0; round < 12; round++) {
    const room = setup("2027-03-01T23:00:00.000Z");
    const model = new Model();
    for (let step = 0; step < 220; step++) {
      // Sometimes no time passes, so holds can end at the very same instant.
      room.clock.time += [0, 0, 60_000, 200_000, 600_000, 5_000_000][random(6)];
      if (random(12) === 0) room.restart();
      const now = room.clock.time;
      const today = dateAt(now);
      model.advance(now);
      const checkIn = addDays(today, random(14) - 1);
      const checkOut = addDays(checkIn, random(6));
      const valid = checkIn >= today && checkOut > checkIn;
      const row = model.rows[random(model.rows.length)];
      let expected = 200;
      let actual = 200;
      let result: Booking | undefined;
      const attempt = (work: () => Booking) => {
        try {
          result = work();
        } catch (error) {
          if (!(error instanceof BookingError)) throw error;
          actual = error.status;
        }
      };
      const action = random(8);
      if (action < 4 || !row) {
        const kind = [{}, { hold: true }, { waitlist: true }, { hold: true }][random(4)] as {
          hold?: boolean;
          waitlist?: boolean;
        };
        const free = model.free(checkIn, checkOut);
        if (!valid) expected = 400;
        else if (!free && !kind.waitlist) expected = 409;
        attempt(() => room.store.create(stay(checkIn, checkOut, kind)));
        if (result) {
          const status = !free ? "waiting" : kind.hold ? "held" : "confirmed";
          const until = status === "held" ? now + HOLD_SECONDS * 1000 : null;
          model.rows.push({ id: result.id, guestName: "Ada", checkIn, checkOut, status, until, refundAmount: 0 });
        }
      } else if (action === 4) {
        if (!["held", "confirmed"].includes(row.status)) expected = 409;
        else Object.assign(row, { status: "confirmed", until: null });
        attempt(() => room.store.confirm(row.id));
      } else if (action < 7) {
        if (!valid) expected = 400;
        else if (row.status !== "confirmed" || !model.free(checkIn, checkOut, row.id)) expected = 409;
        else {
          Object.assign(row, { checkIn, checkOut });
          model.serve(now);
        }
        attempt(() => room.store.move(row.id, { checkIn, checkOut }));
      } else {
        if (row.status === "expired") expected = 409;
        else if (row.status !== "cancelled") {
          if (row.status === "confirmed") {
            const days = daysBetween(today, row.checkIn);
            const total = daysBetween(row.checkIn, row.checkOut) * PRICE;
            row.refundAmount = days >= 7 ? total : days >= 2 ? Math.floor(total / 2) : 0;
          }
          Object.assign(row, { status: "cancelled", until: null });
          model.serve(now);
        }
        attempt(() => room.store.cancel(row.id));
      }
      assert.equal(actual, expected, `round ${round}, step ${step}`);
      if (step % 5 === 0 || step > 210) {
        assert.deepEqual(
          room.store.list(),
          model.rows.map(({ until, ...r }) => ({
            ...r,
            totalPrice: daysBetween(r.checkIn, r.checkOut) * PRICE,
            holdExpiresAt: until === null ? null : new Date(until).toISOString(),
          })),
          `round ${round}, step ${step}`,
        );
        const taken = model.taken();
        for (const night of room.store.availability(addDays(today, -3), addDays(today, 25))) {
          assert.equal(night.available, !taken.has(night.date), night.date);
        }
      }
    }
    room.store.close();
  }
});
