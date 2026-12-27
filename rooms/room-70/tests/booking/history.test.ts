// Random histories: the real system, which only wakes up when it is asked something, must always agree
// with a naive reference hotel that watches every single hour go by.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, utcDateOf } from "../../lib/booking/dates.ts";
import { BookingError } from "../../lib/booking/errors.ts";
import type { Booking } from "../../lib/booking/types.ts";
import { checkHotel } from "./support/invariants.ts";
import { ReferenceHotel, type ReferenceBooking } from "./support/referenceHotel.ts";
import { HOUR, TestHotel } from "./support/testHotel.ts";

const HISTORIES = 300;
const REQUESTS_PER_HISTORY = 60;

test(`${HISTORIES} random histories end the same whether holds are watched or settled later`, () => {
  const seen = { expired: 0, confirmed: 0, waiting: 0, cancelled: 0, held: 0, refused: 0 };
  for (let seed = 1; seed <= HISTORIES; seed++) {
    try {
      runHistory(seed, seen);
    } catch (error) {
      throw new Error(`History ${seed} went wrong`, { cause: error });
    }
  }
  // The histories are only worth something if they really contain everything.
  for (const [outcome, count] of Object.entries(seen)) assert.ok(count > 50, `too few: ${outcome} ${count}`);
});

function runHistory(seed: number, seen: Record<Booking["status"] | "refused", number>): void {
  const random = randomNumbers(seed);
  const pick = (count: number) => Math.floor(random() * count);

  /** Only wakes up for the requests themselves. */
  const sleepy = new TestHotel("2027-03-01T00:00:00.000Z");
  /** The same system, but asked for all bookings after each hour. */
  const watched = new TestHotel("2027-03-01T00:00:00.000Z");
  const reference = new ReferenceHotel(sleepy.time);

  const passHours = (hours: number) => {
    for (let hour = 0; hour < hours; hour++) {
      watched.time += HOUR;
      watched.bookings.list();
    }
    sleepy.time += hours * HOUR;
    reference.advanceTo(sleepy.time);
  };

  for (let step = 0; step < REQUESTS_PER_HISTORY; step++) {
    // Mostly a few hours, now and then a few days "offline".
    passHours(pick(8) === 0 ? pick(96) : pick(5));

    const guestName = `Guest ${step}`;
    const checkIn = addDays(utcDateOf(sleepy.time), pick(11) - 1);
    const checkOut = addDays(checkIn, 1 + pick(4));
    const index = pick(reference.bookings.length + 1);
    const holdHours = 1 + pick(30);
    const action = pick(12);

    const wish = action < 2 ? "book" : action < 5 ? "hold" : "waitlist";
    const inReference = () => {
      if (action < 8) return reference.create(guestName, checkIn, checkOut, wish, holdHours);
      if (action === 8) return reference.confirm(index);
      if (action === 9) return reference.move(index, checkIn, checkOut);
      return reference.cancel(index);
    };
    const inSystem = (hotel: TestHotel) => {
      const id = hotel.database.prepare("SELECT id FROM bookings WHERE seq = ?").get(index + 1) as { id: string } | undefined;
      hotel.holdSeconds = holdHours * 3600;
      if (action < 8) return hotel.book(guestName, checkIn, checkOut, wish === "book" ? {} : { [wish]: true });
      if (action === 8) return hotel.bookings.confirm(id?.id ?? "nobody");
      if (action === 9) return hotel.bookings.move(id?.id ?? "nobody", { checkIn, checkOut });
      return hotel.bookings.cancel(id?.id ?? "nobody");
    };

    const expected = describeOutcome(inReference);
    assert.deepEqual(describeOutcome(() => inSystem(sleepy)), expected, `request ${step}, settled late`);
    assert.deepEqual(describeOutcome(() => inSystem(watched)), expected, `request ${step}, watched`);
    if (typeof expected === "string") seen.refused++;

    // Looking at the list settles the past, so do not look too often.
    if (pick(10) === 0) compare(sleepy, reference);
  }

  for (const { status } of reference.bookings) seen[status]++;
  passHours(pick(200));
  compare(sleepy, reference);
  compare(watched, reference);
}

function compare(hotel: TestHotel, reference: ReferenceHotel): void {
  checkHotel(hotel);
  assert.deepEqual(hotel.bookings.list().map(comparable), reference.bookings.map(comparable));
}

/** The booking without its id, or the kind of refusal. */
function describeOutcome(request: () => Booking | ReferenceBooking | string) {
  try {
    const outcome = request();
    return typeof outcome === "string" ? outcome : comparable(outcome);
  } catch (error) {
    if (error instanceof BookingError) return error.kind;
    throw error;
  }
}

function comparable({ guestName, checkIn, checkOut, status, holdExpiresAt, refundAmount }: Booking | ReferenceBooking) {
  const end = holdExpiresAt === null ? null : new Date(holdExpiresAt).toISOString();
  return { guestName, checkIn, checkOut, status, holdExpiresAt: end, refundAmount };
}

/** A small generator with a seed (mulberry32), so that a failed history can be repeated. */
function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
