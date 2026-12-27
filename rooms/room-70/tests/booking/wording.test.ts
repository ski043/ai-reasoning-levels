// What guests are told before and after they decide: refunds, limits, and what else happens to their stays.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  bookingNews,
  cancelQuestion,
  cutNote,
  holdLength,
  movedTerms,
  nextInLine,
  RECEPTION_CALLS,
  stayDates,
  waitingTerms,
} from "../../components/reservations/wording.ts";
import {
  addDays,
  bookedByFreeing,
  countNights,
  nameLength,
  refundIfCancelled,
  refundShare,
  type Booking,
  type BookingStatus,
} from "../../lib/client/bookings.ts";

// Moments are told on the guest's own clock. This guest lives where the hotel is.
process.env.TZ = "UTC";

const TODAY = "2027-03-01";

const stay = (daysAhead: number, nights = 2) => ({
  checkIn: addDays(TODAY, daysAhead),
  checkOut: addDays(TODAY, daysAhead + nights),
});

function booking(status: BookingStatus, daysAhead: number, nights = 2): Booking {
  const dates = stay(daysAhead, nights);
  return {
    id: `${status}-${daysAhead}`,
    guestName: "Ada Lovelace",
    ...dates,
    totalPrice: countNights(dates) * 42_000,
    status,
    holdExpiresAt: null,
    refundAmount: 0,
  };
}

describe("the refund", () => {
  test("shrinks at seven days and at two days before arrival", () => {
    const shares = [30, 7, 6, 2, 1, 0, -1].map((days) => refundShare(stay(days), TODAY));
    assert.deepEqual(shares, [1, 1, 0.5, 0.5, 0, 0, 0]);
  });

  test("only exists for what was paid", () => {
    assert.equal(refundIfCancelled(booking("confirmed", 10), TODAY), 84_000);
    assert.equal(refundIfCancelled(booking("confirmed", 3), TODAY), 42_000);
    assert.equal(refundIfCancelled(booking("held", 10), TODAY), 0);
    assert.equal(refundIfCancelled(booking("waiting", 10), TODAY), 0);
  });

  test("is announced before joining the waiting list", () => {
    assert.match(waitingTerms(stay(1), TODAY), /^Arrival is so close that nothing comes back .* once it is yours\.$/);
    assert.match(waitingTerms(stay(4), TODAY), /^Once it is yours, cancel before .* half of it comes back; after that, nothing\.$/);
    assert.match(waitingTerms(stay(20), TODAY), /^Once it is yours, cancel before .* all of it comes back; before .* half\.$/);
  });

  test("is stressed when new dates bring back less than the old ones", () => {
    const later = booking("confirmed", 20);
    assert.deepEqual(movedTerms(later, stay(1), TODAY), {
      isWorse: true,
      text: "Mind the refund: today you could still cancel and get everything back. With the new dates nothing comes back.",
    });
    const half = movedTerms(later, stay(4), TODAY);
    assert.equal(half.isWorse, true);
    assert.match(half.text, /get everything back\. With the new dates it is half at most, and nothing after the end of 3.March, your time\.$/);
    assert.match(movedTerms(booking("confirmed", 4), stay(0), TODAY).text, /get half back\. With the new dates nothing comes back\.$/);
  });

  test("is told calmly when nothing gets worse today", () => {
    const sooner = movedTerms(booking("confirmed", 20), stay(10), TODAY);
    assert.equal(sooner.isWorse, false);
    assert.match(sooner.text, /^With the new dates the time to cancel ends sooner\. Cancel before /);
    const later = movedTerms(booking("confirmed", 4), stay(20), TODAY);
    assert.equal(later.isWorse, false);
    assert.match(later.text, /^Cancel before /);
    // A hold has not been paid, so it has nothing to lose.
    assert.equal(movedTerms(booking("held", 20), stay(1), TODAY).isWorse, false);
  });
});

describe("after a cancellation", () => {
  const cancelled = (refundAmount = 0): Booking => ({ ...booking("cancelled", 1), refundAmount });

  test("nobody hears about refunds who never paid", () => {
    assert.equal(bookingNews(cancelled(), TODAY, "held"), "The hold is gone. Nothing was charged.");
    assert.equal(bookingNews(cancelled(), TODAY, "waiting"), "You are off the waiting list. Nothing was charged.");
  });

  test("a booking says what comes back", () => {
    assert.equal(bookingNews(cancelled(42_000), TODAY, "confirmed"), "$420 comes back to you.");
    assert.equal(bookingNews(cancelled(), TODAY, "confirmed"), "It was too late for a refund, so nothing comes back.");
  });

  test("a booking from another browser claims nothing that is not known", () => {
    assert.equal(bookingNews(cancelled(), TODAY), "Nothing comes back for this one.");
  });

  test("the question before it fits what is given up", () => {
    assert.match(cancelQuestion(booking("held", 1), TODAY), /A hold costs nothing/);
    assert.match(cancelQuestion(booking("waiting", 1), TODAY), /Nothing was paid/);
    assert.match(cancelQuestion(booking("confirmed", 1), TODAY), /too late for a refund\. Nothing of the \$840 comes back\.$/);
  });
});

describe("own waiting stays that move up", () => {
  const free = () => true;

  test("are those that only lacked the nights now given back", () => {
    const fits = booking("waiting", 10);
    const elsewhere = booking("waiting", 20);
    const past = booking("waiting", -1);
    assert.deepEqual(bookedByFreeing(stay(9, 4), [elsewhere, fits, past], TODAY, free), [fits]);
    // The second night belongs to somebody else and stays taken.
    assert.deepEqual(bookedByFreeing(stay(10, 1), [fits], TODAY, (night) => night !== addDays(TODAY, 11)), []);
  });

  test("are served from the oldest, and each night only once", () => {
    const oldest = { ...booking("waiting", 10), id: "oldest" };
    const newest = { ...booking("waiting", 11), id: "newest" };
    assert.deepEqual(bookedByFreeing(stay(10, 5), [newest, oldest], TODAY, free), [oldest]);
  });

  test("are named with their price, because it falls due at once", () => {
    assert.equal(nextInLine([]), "");
    assert.equal(
      nextInLine([booking("waiting", 10, 3)]),
      "Your waiting stay Thu 11 to Sun 14 March 2027, for $1,260, would then be booked at once, unless somebody has waited longer.",
    );
    assert.match(nextInLine([booking("waiting", 10), booking("waiting", 20)]), /^Your waiting stays .*, for \$840, and .*, for \$840, would then/);
  });
});

test("reception tells everything that changed at one moment in one call", () => {
  const { changed } = RECEPTION_CALLS;
  const [first, second] = [stay(3, 1), stay(5, 2)];
  assert.equal(changed([first], []), "Reception: your hold has run out, Thu 4 to Fri 5 March 2027.");
  assert.equal(
    changed([], [second, first]),
    "Reception: the nights came free. You are booked, Thu 4 to Fri 5 March 2027, and Sat 6 to Mon 8 March 2027.",
  );
  assert.equal(
    changed([first], [first]),
    "Reception: your hold has run out, Thu 4 to Fri 5 March 2027. Then the nights came free. You are booked, Thu 4 to Fri 5 March 2027.",
  );
});

describe("limits", () => {
  test("names are counted like at the hotel: whole characters, no spaces at the ends", () => {
    assert.equal(nameLength("  Ada  "), 3);
    assert.equal(nameLength("🐈".repeat(100)), 100);
    assert.equal(nameLength(" ".repeat(200)), 0);
  });

  test("a choice that was cut to the longest stay says which end moved", () => {
    assert.equal(cutNote(stay(0, 30), "departure"), "Our longest stay is 30 nights, so this one ends on 31 March.");
    assert.equal(cutNote(stay(0, 30), "arrival"), "Our longest stay is 30 nights, so this one begins on 1 March.");
  });

  test("the length of a hold is never made to sound longer than it is", () => {
    const words = {
      0: "no time at all",
      1: "1 second",
      20: "20 seconds",
      60: "1 minute",
      90: "90 seconds",
      600: "10 minutes",
      750: "about 12 minutes",
      3600: "1 hour",
      5400: "90 minutes",
      86_400: "1 day",
    };
    for (const [seconds, text] of Object.entries(words)) assert.equal(holdLength(Number(seconds)), text);
  });
});

test("the dates of a stay only repeat what differs", () => {
  assert.equal(stayDates({ checkIn: "2027-01-01", checkOut: "2027-01-04" }), "Fri 1 to Mon 4 January 2027");
  assert.equal(stayDates({ checkIn: "2027-01-30", checkOut: "2027-02-02" }), "Sat 30 January to Tue 2 February 2027");
  assert.equal(stayDates({ checkIn: "2026-12-30", checkOut: "2027-01-02" }, true), "Wed 30 Dec 2026 to Sat 2 Jan 2027");
  assert.equal(stayDates({ checkIn: "2027-01-30", checkOut: "2027-02-02" }, true), "Sat 30 Jan to Tue 2 Feb 2027");
});
