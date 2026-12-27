// Changes that arrive together are stored together, but nobody may notice.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Booking } from "../../lib/booking/types.ts";
import { ChangeQueue } from "../../lib/booking/changeQueue.ts";
import { checkHotel } from "./support/invariants.ts";
import { refusal, SECOND, TestHotel } from "./support/testHotel.ts";

const DATES = { checkIn: "2027-03-01", checkOut: "2027-03-03" };

function openHotel() {
  const hotel = new TestHotel();
  const queue = new ChangeQueue(hotel.bookings);
  const book = (guestName: string, extra = {}) => queue.add((bookings) => bookings.create({ guestName, ...DATES, ...extra }));
  return { hotel, queue, book };
}

test("changes are done in the order of arrival and each gets its own answer", async () => {
  const { hotel, queue, book } = openHotel();
  const first = hotel.hold("First", DATES.checkIn, DATES.checkOut);
  const answers = await Promise.allSettled([
    book("Too soon"),
    book("Waiting", { waitlist: true }),
    queue.add((bookings) => bookings.cancel(first.id)),
    book("Too late"),
    queue.add((bookings) => bookings.confirm("nobody")),
  ]);
  assert.deepEqual(answers.map(({ status }) => status), ["rejected", "fulfilled", "fulfilled", "rejected", "rejected"]);
  assert.ok(refusal("conflict")((answers[0] as PromiseRejectedResult).reason));
  assert.ok(refusal("notFound")((answers[4] as PromiseRejectedResult).reason));
  assert.equal((answers[1] as PromiseFulfilledResult<Booking>).value.status, "waiting", "it was, at that moment");
  assert.equal(hotel.summary(), "First: cancelled, Waiting: confirmed");
  checkHotel(hotel);
});

test("many changes that arrive together need only one transaction", async () => {
  const { hotel, book } = openHotel();
  let commits = 0;
  const { exec } = hotel.database;
  hotel.database.exec = (sql) => {
    if (sql === "COMMIT") commits++;
    exec.call(hotel.database, sql);
  };
  const answers = await Promise.allSettled(Array.from({ length: 50 }, (_, guest) => book(`Guest ${guest}`)));
  assert.equal(commits, 1);
  assert.equal(answers.filter(({ status }) => status === "fulfilled").length, 1);
});

test("each change in a batch sees the time go on", async () => {
  const { hotel, queue, book } = openHotel();
  hotel.hold("Ada", DATES.checkIn, DATES.checkOut, 10);
  const early = book("Bob");
  const late = queue.add((bookings) => {
    hotel.time += 10 * SECOND;
    return bookings.create({ guestName: "Cy", ...DATES });
  });
  await assert.rejects(early, refusal("conflict"));
  assert.equal((await late).status, "confirmed");
  assert.equal(hotel.summary(), "Ada: expired, Cy: confirmed");
});

test("an unexpected failure promises nothing to anybody and does not stop the queue", async () => {
  const { hotel, queue, book } = openHotel();
  const answers = await Promise.allSettled([
    book("Ada"),
    queue.add(() => {
      throw new Error("broken disk");
    }),
  ]);
  for (const answer of answers) assert.match(String((answer as PromiseRejectedResult).reason), /broken disk/);
  assert.deepEqual(hotel.bookings.list(), []);
  assert.equal((await book("Bob")).status, "confirmed");
  checkHotel(hotel);
});
