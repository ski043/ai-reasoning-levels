import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { day, sleep, startHotel } from "./server.mjs";

const run = { concurrency: true };

describe("power cuts", run, () => {
  test("nothing is lost, and holds run out in order while the app is off", async () => {
    let hotel = await startHotel({ holdSeconds: 600 });
    const { folder } = hotel;
    const hold = async (n, a, b) => (await hotel.book(n, a, b, { hold: true })).body;
    const wait = async (n, a, b) => (await hotel.book(n, a, b, { waitlist: true })).body;

    // First and Second free one night each. Both is older than Single, but only
    // fits if the two holds are wrongly handled as one moment.
    const first = await hold("First", 10, 11);
    const second = await hold("Second", 11, 12);
    const both = await wait("Both", 10, 12);
    const single = await wait("Single", 10, 11);
    // Two that end in the very same instant do free both nights at once.
    const twinA = await hold("Twin A", 20, 21);
    const twinB = await hold("Twin B", 21, 22);
    const pair = await wait("Pair", 20, 22);
    const solo = await wait("Solo", 20, 21);
    // Yesterday's guest: the hold ended while their check-in was still ahead.
    const old = await hold("Old", 30, 31);
    const inTime = await wait("In time", 30, 31);
    // This one's hold only ended after the check-in day had passed.
    const stale = await hold("Stale", 35, 36);
    const tooLate = await wait("Too late", 35, 36);
    const alive = await hold("Alive", 40, 41);
    const kept = (await hotel.book("Kept", 50, 52)).body;
    const before = (await hotel.call("GET", "/api/bookings")).body.bookings;
    await hotel.stop("SIGKILL");

    const now = Date.now();
    const endsAt = (b, time) =>
      hotel.sql("UPDATE bookings SET hold_expires_at = ? WHERE id = ?", time, b.id);
    const isFor = (b, from) => {
      hotel.sql("UPDATE bookings SET check_in = ?, check_out = ? WHERE id = ?", day(from), day(from + 1), b.id);
      hotel.sql("UPDATE occupied_nights SET night = ? WHERE booking_id = ?", day(from), b.id);
    };
    endsAt(first, now - 60_000);
    endsAt(second, now - 30_000);
    endsAt(twinA, now - 20_000);
    endsAt(twinB, now - 20_000);
    endsAt(old, now - 3 * 86_400_000);
    isFor(old, -2);
    isFor(inTime, -2);
    endsAt(stale, now - 10_000);
    isFor(stale, -1);
    isFor(tooLate, -1);

    hotel = await startHotel({ holdSeconds: 5, dataDir: folder });
    const status = async (b) => (await hotel.get(b.id)).status;
    assert.equal((await hotel.book("Newcomer", 10, 11)).status, 409);
    for (const b of [first, second, twinA, twinB, old, stale]) assert.equal(await status(b), "expired");
    assert.equal(await status(both), "waiting");
    assert.equal(await status(single), "confirmed");
    assert.equal(await status(pair), "confirmed");
    assert.equal(await status(solo), "waiting");
    assert.equal(await status(inTime), "confirmed");
    assert.equal(await status(tooLate), "waiting");
    assert.deepEqual(await hotel.get(alive.id), alive, "a restart does not touch a running hold");
    assert.deepEqual(await hotel.get(kept.id), kept);
    const later = (await hotel.call("GET", "/api/bookings")).body.bookings;
    assert.deepEqual(later.map((b) => b.id), before.map((b) => b.id));

    // A waiting stay in the past is never confirmed, whatever else is freed.
    const { body: extra } = await hotel.book("Extra", 60, 61);
    await hotel.call("DELETE", `/api/bookings/${extra.id}`);
    assert.equal(await status(tooLate), "waiting");
    await hotel.stop();
    hotel.clean();
  });

  test("a booking that was answered survives being killed mid-storm", async () => {
    let hotel = await startHotel();
    const { folder } = hotel;
    const answered = [];
    const storm = Array.from({ length: 150 }, (_, i) =>
      hotel.book(`Guest ${i}`, i + 1, i + 2).then(
        (answer) => answered.push(answer.body),
        () => {},
      ),
    );
    while (answered.length < 20) await sleep(1);
    await hotel.stop("SIGKILL");
    await Promise.all(storm);
    hotel = await startHotel({ dataDir: folder });
    for (const booking of answered) assert.deepEqual(await hotel.get(booking.id), booking);
    await hotel.stop();
    hotel.clean();
  });

  test("two copies of the app can share one set of books", async () => {
    const one = await startHotel();
    const two = await startHotel({ dataDir: one.folder });
    const answers = await Promise.all(
      Array.from({ length: 80 }, (_, i) => (i % 2 ? one : two).book(`Guest ${i}`, 5 + (i % 4), 6 + (i % 4))),
    );
    assert.equal(answers.filter((a) => a.status === 201).length, 4);
    assert.equal(answers.filter((a) => a.status === 409).length, 76);
    await Promise.all([one.stop(), two.stop()]);
    one.clean();
  });
});
