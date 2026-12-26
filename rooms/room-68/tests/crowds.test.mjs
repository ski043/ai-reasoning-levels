import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { day, startHotel } from "./server.mjs";

const run = { concurrency: true };

describe("many guests at once", run, () => {
  let hotel;
  before(async () => { hotel = await startHotel(); });
  after(async () => { await hotel.stop(); hotel.clean(); });

  test("200 guests, one night, one winner", async () => {
    const answers = await Promise.all(
      Array.from({ length: 200 }, (_, i) => hotel.book(`Guest ${i}`, 10, 11, { hold: i % 2 === 0 })),
    );
    assert.equal(answers.filter((a) => a.status === 201).length, 1);
    assert.equal(answers.filter((a) => a.status === 409).length, 199);
  });

  test("a storm of bookings, moves and cancellations never double-books", async () => {
    const mine = [];
    const pick = (n) => Math.floor(Math.random() * n);
    await Promise.all(
      Array.from({ length: 40 }, async (_, guest) => {
        for (let turn = 0; turn < 25; turn++) {
          const from = 20 + pick(40);
          const to = from + 1 + pick(5);
          const id = mine[pick(mine.length)];
          const action = pick(6);
          let answer;
          if (action === 0 && id) answer = await hotel.call("DELETE", `/api/bookings/${id}`);
          else if (action === 1 && id) {
            answer = await hotel.call("PATCH", `/api/bookings/${id}`, {
              checkIn: day(from), checkOut: day(to),
            });
          } else if (action === 2 && id) {
            answer = await hotel.call("POST", `/api/bookings/${id}/confirm`);
          } else {
            answer = await hotel.book(`Guest ${guest}`, from, to, {
              hold: action === 3, waitlist: action === 4,
            });
            if (answer.status === 201) mine.push(answer.body.id);
          }
          assert.ok([200, 201, 409].includes(answer.status), `unexpected ${answer.status}`);
        }
      }),
    );
    const { bookings } = (await hotel.call("GET", "/api/bookings")).body;
    const storm = bookings.filter((b) => b.checkIn >= day(20));
    assert.equal(storm.length, mine.length, "every accepted booking is on the books");
    const taken = new Map();
    for (const b of storm.filter((b) => ["held", "confirmed"].includes(b.status))) {
      for (let night = b.checkIn; night < b.checkOut; ) {
        assert.ok(!taken.has(night), `double booking on ${night}`);
        taken.set(night, b.id);
        night = new Date(Date.parse(night) + 86_400_000).toISOString().slice(0, 10);
      }
    }
    const { nights } = (
      await hotel.call("GET", `/api/availability?from=${day(20)}&to=${day(70)}`)
    ).body;
    for (const n of nights) assert.equal(n.available, !taken.has(n.date), n.date);
    for (const b of storm.filter((b) => b.status === "waiting")) {
      const free = nights.filter((n) => n.date >= b.checkIn && n.date < b.checkOut);
      assert.ok(free.some((n) => !n.available), "nobody waits for a stay that is free");
    }
  });
});
