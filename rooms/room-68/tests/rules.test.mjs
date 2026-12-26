import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { day, startHotel } from "./server.mjs";

const run = { concurrency: true };

describe("requests and rules", run, () => {
  let hotel;
  let price;
  before(async () => {
    hotel = await startHotel();
    price = (await hotel.call("GET", "/api/room")).body.pricePerNight;
  });
  after(async () => {
    await hotel.stop();
    hotel.clean();
  });

  test("the room has a name, a description and a price", async () => {
    const { status, body } = await hotel.call("GET", "/api/room");
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["description", "name", "pricePerNight"]);
    assert.ok(Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
  });

  test("a booking has exactly the documented shape", async () => {
    const { status, body } = await hotel.book("  Ada Lovelace  ", 100, 103);
    assert.equal(status, 201);
    assert.deepEqual(body, {
      id: body.id,
      guestName: "Ada Lovelace",
      checkIn: day(100),
      checkOut: day(103),
      totalPrice: 3 * price,
      status: "confirmed",
      holdExpiresAt: null,
      refundAmount: 0,
    });
    assert.deepEqual(await hotel.get(body.id), body);
    assert.equal(await hotel.nights(99, 104), ".xxx.");
  });

  test("the check-out day is free for the next guest", async () => {
    assert.equal((await hotel.book("First", 110, 112)).status, 201);
    assert.equal((await hotel.book("Overlap", 111, 113)).status, 409);
    assert.equal((await hotel.book("Next", 112, 114)).status, 201);
    assert.equal((await hotel.book("Before", 108, 110)).status, 201);
    assert.equal(await hotel.nights(107, 115), ".xxxxxx.");
  });

  test("guests cannot set the price", async () => {
    const { body } = await hotel.book("Cheapskate", 120, 122, { totalPrice: 1, pricePerNight: 1 });
    assert.equal(body.totalPrice, 2 * price);
    const moved = await hotel.call("PATCH", `/api/bookings/${body.id}`, {
      checkIn: day(120),
      checkOut: day(123),
      totalPrice: 1,
      status: "cancelled",
      guestName: "Someone else",
    });
    assert.equal(moved.body.totalPrice, 3 * price);
    assert.equal(moved.body.status, "confirmed");
    assert.equal(moved.body.guestName, "Cheapskate");
  });

  const good = () => ({ guestName: "A", checkIn: day(200), checkOut: day(201) });
  const bad = {
    "no name": { guestName: undefined },
    "blank name": { guestName: "   " },
    "name too long": { guestName: "x".repeat(101) },
    "name not text": { guestName: 42 },
    "no check-in": { checkIn: undefined },
    "no check-out": { checkOut: undefined },
    "29 February in a normal year": { checkIn: "2027-02-29", checkOut: "2027-03-02" },
    "month 13": { checkIn: "2027-13-01", checkOut: "2027-13-02" },
    "date with a time": { checkIn: `${day(200)}T00:00:00Z` },
    "date without zeros": { checkIn: "2027-3-1", checkOut: "2027-3-2" },
    "date as number": { checkIn: 20270301 },
    "yesterday": { checkIn: day(-1), checkOut: day(1) },
    "zero nights": { checkOut: day(200) },
    "backwards": { checkOut: day(199) },
    "31 nights": { checkOut: day(231) },
    "hold as text": { hold: "true" },
    "waitlist as number": { waitlist: 1 },
    "hold as null": { hold: null },
    "hold and waitlist": { hold: true, waitlist: true },
  };
  for (const [name, change] of Object.entries(bad)) {
    test(`rejects a booking: ${name}`, async () => {
      const { status, body } = await hotel.call("POST", "/api/bookings", { ...good(), ...change });
      assert.equal(status, 400);
      assert.deepEqual(Object.keys(body), ["error"]);
      assert.ok(body.error.length > 10);
    });
  }
  for (const [name, body] of Object.entries({
    "broken JSON": '{"guestName":',
    "empty body": "",
    "a list": "[]",
    "null": "null",
    "text": '"hello"',
  })) {
    test(`rejects a body that is ${name}`, async () => {
      const answer = await hotel.call("POST", "/api/bookings", body);
      assert.equal(answer.status, 400);
      assert.equal(typeof answer.body.error, "string");
    });
  }

  test("accepts the edges of what is allowed", async () => {
    assert.equal((await hotel.book("x".repeat(100), 300, 330)).status, 201);
    assert.equal((await hotel.book(` ${"🎆".repeat(100)} `, 330, 331)).status, 201);
    assert.equal((await hotel.book("Tonight", 0, 1)).status, 201);
    assert.equal(
      (await hotel.call("POST", "/api/bookings", {
        guestName: "Leap", checkIn: "2028-02-29", checkOut: "2028-03-01",
      })).status,
      201,
    );
  });

  test("availability checks its range", async () => {
    const ask = (query) => hotel.call("GET", `/api/availability${query}`);
    for (const query of [
      "", `?from=${day(1)}`, `?to=${day(1)}`, "?from=2027-02-30&to=2027-03-02",
      `?from=${day(5)}&to=${day(4)}`, "?from=soon&to=later",
    ]) {
      const { status, body } = await ask(query);
      assert.equal(status, 400, query);
      assert.equal(typeof body.error, "string");
    }
    assert.deepEqual((await ask("?from=2027-02-27&to=2027-03-02")).body, {
      nights: ["2027-02-27", "2027-02-28", "2027-03-01"].map((date) => ({ date, available: true })),
    });
    assert.deepEqual((await ask("?from=2027-02-27&to=2027-02-27")).body, { nights: [] });
  });

  test("unknown bookings and addresses are a 404 with a message", async () => {
    const dates = { checkIn: day(1), checkOut: day(2) };
    for (const [method, path, body] of [
      ["GET", "/api/bookings/nope"],
      ["DELETE", "/api/bookings/nope"],
      ["POST", "/api/bookings/nope/confirm"],
      ["PATCH", "/api/bookings/nope", dates],
      ["GET", "/api/minibar"],
    ]) {
      const answer = await hotel.call(method, path, body);
      assert.equal(answer.status, 404, `${method} ${path}`);
      assert.deepEqual(Object.keys(answer.body), ["error"]);
    }
  });

  test("moving a booking", async () => {
    const { body: mine } = await hotel.book("Mover", 400, 403);
    const { body: other } = await hotel.book("Other", 405, 407);
    const move = (from, to) =>
      hotel.call("PATCH", `/api/bookings/${mine.id}`, { checkIn: day(from), checkOut: day(to) });

    const overlap = await move(401, 405);
    assert.equal(overlap.status, 200);
    assert.deepEqual(overlap.body, {
      ...mine, checkIn: day(401), checkOut: day(405), totalPrice: 4 * price,
    });
    assert.equal(await hotel.nights(400, 408), ".xxxxxx.");

    assert.equal((await move(404, 406)).status, 409);
    assert.deepEqual(await hotel.get(mine.id), overlap.body);
    assert.equal((await move(404, 404)).status, 400);
    assert.equal((await move(-1, 2)).status, 400);
    assert.equal((await hotel.call("PATCH", `/api/bookings/${mine.id}`, {})).status, 400);
    assert.equal(
      (await hotel.call("PATCH", `/api/bookings/${mine.id}`, { checkIn: day(402) })).status, 400,
    );
    assert.deepEqual(await hotel.get(mine.id), overlap.body);

    await hotel.call("DELETE", `/api/bookings/${other.id}`);
    assert.equal(
      (await hotel.call("PATCH", `/api/bookings/${other.id}`, {
        checkIn: day(410), checkOut: day(411),
      })).status,
      409,
    );
    const { body: held } = await hotel.book("Held", 412, 413, { hold: true });
    assert.equal(
      (await hotel.call("PATCH", `/api/bookings/${held.id}`, {
        checkIn: day(414), checkOut: day(415),
      })).status,
      409,
    );
  });

  test("refunds follow the days until check-in", async () => {
    const odd = 3;
    for (const [from, to, share] of [
      [1, 2, 0], [2, 2 + odd, 0.5], [6, 7, 0.5], [7, 8, 1], [30, 31, 1],
    ]) {
      const { body } = await hotel.book(`In ${from} days`, from, to);
      const { status, body: gone } = await hotel.call("DELETE", `/api/bookings/${body.id}`);
      assert.equal(status, 200);
      assert.deepEqual(gone, {
        ...body, status: "cancelled", refundAmount: Math.floor(body.totalPrice * share),
      });
      const again = await hotel.call("DELETE", `/api/bookings/${body.id}`);
      assert.equal(again.status, 200);
      assert.deepEqual(again.body, gone);
      assert.equal(await hotel.nights(from, to), ".".repeat(to - from));
    }
  });

  test("a hold blocks its nights, can be confirmed twice, and refunds nothing", async () => {
    const { status, body } = await hotel.book("Holder", 420, 422, { hold: true });
    assert.equal(status, 201);
    assert.equal(body.status, "held");
    const left = Date.parse(body.holdExpiresAt) - Date.now();
    assert.ok(left > 590_000 && left <= 600_000, `600 seconds by default, got ${left} ms`);
    assert.match(body.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal((await hotel.book("Rival", 421, 422)).status, 409);
    const confirm = () => hotel.call("POST", `/api/bookings/${body.id}/confirm`);
    const first = await confirm();
    assert.deepEqual(first, {
      status: 200, body: { ...body, status: "confirmed", holdExpiresAt: null },
    });
    assert.deepEqual(await confirm(), first);

    const { body: dropped } = await hotel.book("Dropped", 423, 424, { hold: true });
    const { body: cancelled } = await hotel.call("DELETE", `/api/bookings/${dropped.id}`);
    assert.equal(cancelled.refundAmount, 0);
    assert.equal(cancelled.holdExpiresAt, null);
    assert.equal((await hotel.call("POST", `/api/bookings/${dropped.id}/confirm`)).status, 409);
  });

  test("the waiting list is served in order, and skips those who do not fit", async () => {
    const wait = (name, from, to) => hotel.book(name, from, to, { waitlist: true });
    assert.equal((await wait("Lucky", 500, 501)).body.status, "confirmed");
    const { body: long } = await hotel.book("Long", 510, 514);
    const { body: blocker } = await hotel.book("Blocker", 514, 515);
    const { status, body: big } = await wait("Big", 512, 515);
    assert.equal(status, 201);
    assert.equal(big.status, "waiting");
    const { body: small } = await wait("Small", 510, 512);
    const { body: late } = await wait("Late", 511, 513);
    const { body: tail } = await wait("Tail", 513, 514);
    assert.equal((await hotel.call("POST", `/api/bookings/${big.id}/confirm`)).status, 409);

    await hotel.call("DELETE", `/api/bookings/${long.id}`);
    const now = async (b) => (await hotel.get(b.id)).status;
    assert.equal(await now(big), "waiting");
    assert.equal(await now(small), "confirmed");
    assert.equal(await now(late), "waiting");
    assert.equal(await now(tail), "confirmed");
    assert.equal(await hotel.nights(510, 515), "xx.xx");

    // Moving away also frees nights: Tail leaves 513, Blocker leaves 514.
    const move = (b, from, to) =>
      hotel.call("PATCH", `/api/bookings/${b.id}`, { checkIn: day(from), checkOut: day(to) });
    assert.equal((await move(tail, 520, 521)).status, 200);
    assert.equal(await now(big), "waiting");
    assert.equal((await move(blocker, 521, 522)).status, 200);
    assert.equal(await now(big), "confirmed");
    assert.equal(await now(late), "waiting");

    const { body: left } = await hotel.call("DELETE", `/api/bookings/${late.id}`);
    assert.equal(left.status, "cancelled");
    assert.equal(left.refundAmount, 0);
    await hotel.call("DELETE", `/api/bookings/${big.id}`);
    assert.equal(await now(late), "cancelled");
  });

  test("a move that hands its old nights to the waiting list keeps what it took", async () => {
    const { body: mover } = await hotel.book("Mover", 530, 532);
    const { body: both } = await hotel.book("Both", 530, 534, { waitlist: true });
    const { body: one } = await hotel.book("One", 530, 531, { waitlist: true });
    await hotel.call("PATCH", `/api/bookings/${mover.id}`, { checkIn: day(531), checkOut: day(533) });
    assert.equal((await hotel.get(both.id)).status, "waiting");
    assert.equal((await hotel.get(one.id)).status, "confirmed");
    assert.equal(await hotel.nights(530, 534), "xxx.");
  });
});
