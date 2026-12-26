import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { day, sleep, startHotel } from "./server.mjs";

const run = { concurrency: true };

describe("holds run out", run, () => {
  let hotel;
  before(async () => { hotel = await startHotel({ holdSeconds: 1.5 }); });
  after(async () => { await hotel.stop(); hotel.clean(); });

  test("at the exact moment, everywhere, and the waiting list is first", async () => {
    const { body: held } = await hotel.book("Holder", 10, 12, { hold: true });
    const { body: waiting } = await hotel.book("Waiting", 11, 12, { waitlist: true });
    const { body: alone } = await hotel.book("Alone", 20, 21, { hold: true });
    const end = Date.parse(alone.holdExpiresAt);
    assert.ok(end - Date.now() > 1000 && end - Date.now() <= 1500);
    await sleep(end - Date.now() - 150);
    assert.equal((await hotel.get(alone.id)).status, "held");
    await sleep(end - Date.now() + 2);
    // A newcomer is the first to ask, and still comes second to the waiting guest.
    assert.equal((await hotel.book("Newcomer", 11, 12)).status, 409);
    assert.equal((await hotel.get(waiting.id)).status, "confirmed");
    assert.deepEqual(await hotel.get(held.id), { ...held, status: "expired", holdExpiresAt: null });
    assert.equal((await hotel.call("POST", `/api/bookings/${held.id}/confirm`)).status, 409);
    assert.equal((await hotel.call("DELETE", `/api/bookings/${held.id}`)).status, 409);
    assert.equal(
      (await hotel.call("PATCH", `/api/bookings/${held.id}`, {
        checkIn: day(30), checkOut: day(31),
      })).status,
      409,
    );
    assert.equal(await hotel.nights(10, 12), ".x");
    assert.equal(await hotel.nights(20, 21), ".");
  });

  test("a confirmed hold does not run out", async () => {
    const { body } = await hotel.book("Quick", 40, 41, { hold: true });
    await hotel.call("POST", `/api/bookings/${body.id}/confirm`);
    await sleep(1700);
    assert.equal((await hotel.get(body.id)).status, "confirmed");
  });
});
