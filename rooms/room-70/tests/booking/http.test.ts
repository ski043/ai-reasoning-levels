// The booking API as the hotel sees it: the real production server, over HTTP.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addDays, datesBetween, utcDateOf } from "../../lib/booking/dates.ts";
import type { NightAvailability, RoomDetails } from "../../lib/booking/types.ts";
import { checkBookings } from "./support/invariants.ts";
import { type Answer, cleanUp, NO_BUILD, RealServer } from "./support/realServer.ts";
import { DAY, MINUTE } from "./support/testHotel.ts";

type ErrorBody = { error: string };

/** The date so many days after the start of the tests, by the UTC calendar. */
const inDays = (days: number) => utcDateOf(START + days * DAY);
const START = Date.now();

async function waitUntil(time: number): Promise<void> {
  while (Date.now() < time) await new Promise((resolve) => setTimeout(resolve, time - Date.now()));
}

const times = <T>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index));

function assertError({ status, body, headers }: Answer<unknown>, expectedStatus: number): void {
  assert.equal(status, expectedStatus);
  assert.match(headers.get("content-type")!, /^application\/json/);
  assert.deepEqual(Object.keys(body as ErrorBody), ["error"]);
  assert.ok((body as ErrorBody).error.length > 10);
}

describe("over HTTP", { skip: NO_BUILD, concurrency: true }, () => {
  after(cleanUp);

  describe("one server", () => {
    let server: RealServer;
    before(async () => {
      server = await RealServer.start({ dataDir: "new/nested/folder" });
    });

    test("describes the room", async () => {
      const { status, body, headers } = await server.request<RoomDetails>("GET", "/room");
      assert.equal(status, 200);
      assert.equal(headers.get("cache-control"), "no-store");
      assert.ok(body.name && body.description && Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
    });

    test("takes a booking through its whole life", async () => {
      const guestName = "Zoë \u0000 \"🐈\" \ud800 O'Hara";
      const created = await server.book(`  ${guestName} `, inDays(40), inDays(43), { totalPrice: 1, status: "held" });
      assert.equal(created.status, 201);
      const { id, ...rest } = created.body;
      assert.deepEqual(rest, {
        guestName,
        checkIn: inDays(40),
        checkOut: inDays(43),
        totalPrice: 126_000,
        status: "confirmed",
        holdExpiresAt: null,
        refundAmount: 0,
      });
      assert.deepEqual((await server.request("GET", `/bookings/${id}`)).body, created.body);
      assert.deepEqual((await server.list()).find((booking) => booking.id === id), created.body);

      const moved = await server.request("PATCH", `/bookings/${id}`, { checkIn: inDays(41), checkOut: inDays(45) });
      assert.equal(moved.status, 200);
      assert.deepEqual(moved.body, { ...created.body, checkIn: inDays(41), checkOut: inDays(45), totalPrice: 168_000 });

      const nights = await server.request<{ nights: NightAvailability[] }>(
        "GET",
        `/availability?from=${inDays(40)}&to=${inDays(46)}`,
      );
      assert.equal(nights.status, 200);
      assert.deepEqual(nights.body.nights, [
        { date: inDays(40), available: true },
        ...[41, 42, 43, 44].map((day) => ({ date: inDays(day), available: false })),
        { date: inDays(45), available: true },
      ]);

      for (let round = 0; round < 2; round++) {
        const cancelled = await server.request("DELETE", `/bookings/${id}`);
        assert.equal(cancelled.status, 200);
        assert.deepEqual(cancelled.body, { ...moved.body, status: "cancelled", refundAmount: 168_000 });
      }
      assertError(await server.request("POST", `/bookings/${id}/confirm`), 409);
      assertError(await server.request("PATCH", `/bookings/${id}`, { checkIn: inDays(41), checkOut: inDays(45) }), 409);
    });

    test("holds for 600 seconds unless told otherwise, and confirms", async () => {
      const earliest = Date.now() + 10 * MINUTE;
      const held = await server.book("Ada", inDays(50), inDays(51), { hold: true });
      const latest = Date.now() + 10 * MINUTE;
      assert.equal(held.status, 201);
      assert.equal(held.body.status, "held");
      const end = Date.parse(held.body.holdExpiresAt!);
      assert.equal(new Date(end).toISOString(), held.body.holdExpiresAt);
      assert.ok(end >= earliest && end <= latest);

      assertError(await server.book("Bob", inDays(50), inDays(52)), 409);
      assertError(await server.request("PATCH", `/bookings/${held.body.id}`, { checkIn: inDays(50), checkOut: inDays(52) }), 409);
      for (let round = 0; round < 2; round++) {
        const confirmed = await server.request("POST", `/bookings/${held.body.id}/confirm`);
        assert.equal(confirmed.status, 200);
        assert.deepEqual(confirmed.body, { ...held.body, status: "confirmed", holdExpiresAt: null });
      }
    });

    test("answers invalid requests with 400 and a message", async () => {
      const valid = { guestName: "Ada", checkIn: inDays(60), checkOut: inDays(61) };
      const wrongBodies: unknown[] = [
        '{"guestName": "Ada"', "", "null", "[]", '"text"', "12", {}, { ...valid, guestName: " " }, { ...valid, checkIn: "2027-02-30" },
        { ...valid, checkIn: inDays(-1) }, { ...valid, checkOut: inDays(91) }, { ...valid, hold: "yes" }, { ...valid, hold: true, waitlist: true },
        { ...valid, padding: "x".repeat(1024 * 1024) }, { ...valid, padding: "x".repeat(5 * 1024 * 1024) },
        Buffer.concat([Buffer.from('{"guestName":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}')]),
      ];
      for (const body of wrongBodies) assertError(await server.request("POST", "/bookings", body), 400);
      assertError(await server.request("POST", "/bookings"), 400);
      for (const body of ["{", "[]", {}, { checkIn: inDays(60) }]) {
        assertError(await server.request("PATCH", "/bookings/nobody", body), 400);
      }
      for (const query of ["", "?from=2027-01-01", "?from=2027-01-02&to=2027-01-01", "?from=2027-01-01&to=soon"]) {
        assertError(await server.request("GET", `/availability${query}`), 400);
      }
      assert.equal((await server.book("Ada", valid.checkIn, valid.checkOut)).status, 201, "nothing was booked by mistake");
    });

    test("reads a long-winded request to its end", async () => {
      const name = `${" ".repeat(100_000)}Ada${" ".repeat(100_000)}`;
      const answer = await server.book(name, inDays(70), inDays(71), { story: "x".repeat(800 * 1024) });
      assert.equal(answer.status, 201);
      assert.equal(answer.body.guestName, "Ada");
    });

    test("answers unknown bookings and addresses with 404", async () => {
      assertError(await server.request("GET", "/bookings/nobody"), 404);
      assertError(await server.request("DELETE", "/bookings/nobody"), 404);
      assertError(await server.request("POST", "/bookings/nobody/confirm"), 404);
      assertError(await server.request("PATCH", "/bookings/nobody", { checkIn: inDays(60), checkOut: inDays(61) }), 404);
      for (const path of ["", "/", "/rooms", "/bookings/nobody/confirm/now", "/bookings/nobody/cancel"]) {
        for (const method of ["GET", "POST", "DELETE"]) assertError(await server.request(method, path), 404);
      }
    });

    test("answers wrong methods with 405 and names the right ones", async () => {
      const allowed: Record<string, string[]> = {
        "/room": ["GET", "HEAD", "OPTIONS"],
        "/availability": ["GET", "HEAD", "OPTIONS"],
        "/bookings": ["GET", "HEAD", "POST", "OPTIONS"],
        "/bookings/nobody": ["GET", "HEAD", "PATCH", "DELETE", "OPTIONS"],
        "/bookings/nobody/confirm": ["POST", "OPTIONS"],
      };
      for (const [path, methods] of Object.entries(allowed)) {
        for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
          const isWrong = !methods.includes(method);
          if (!isWrong && method !== "OPTIONS") continue;
          const answer = await server.request(method, path);
          if (isWrong) assertError(answer, 405);
          assert.equal(answer.headers.get("allow"), methods.join(", "));
        }
      }
    });
  });

  test("gives the same nights to exactly one of many guests who ask at once", async () => {
    const server = await RealServer.start({ dataDir: "rush" });
    const [checkIn, checkOut] = [inDays(20), inDays(23)];
    const answers = await Promise.all(times(80, (guest) => server.book(`Guest ${guest}`, checkIn, checkOut, { hold: guest % 2 === 0 })));
    assert.equal(answers.filter(({ status }) => status === 201).length, 1);
    for (const answer of answers) if (answer.status !== 201) assertError(answer, 409);
    assert.equal((await server.list()).length, 1);

    // The same with a mix of overlapping stays, moves and cancellations.
    const crowd = await Promise.all(
      times(120, async (guest) => {
        const start = 30 + ((guest * 7) % 20);
        const booking = await server.book(`Guest ${guest}`, inDays(start), inDays(start + 1 + (guest % 4)), { waitlist: guest % 3 === 0 });
        if (booking.status !== 201) return booking.status;
        if (guest % 5 === 0) return (await server.request("DELETE", `/bookings/${booking.body.id}`)).status;
        if (guest % 5 !== 1) return booking.status;
        const dates = { checkIn: inDays(start + 2), checkOut: inDays(start + 4) };
        return (await server.request("PATCH", `/bookings/${booking.body.id}`, dates)).status;
      }),
    );
    for (const status of crowd) assert.ok([200, 201, 409].includes(status), String(status));
    checkBookings(await server.list(), Date.now());
  });

  test("lets waiting guests go first, whatever new guests try", async () => {
    const server = await RealServer.start({ dataDir: "queue" });
    const [checkIn, checkOut] = [inDays(20), inDays(22)];
    const first = await server.book("First", checkIn, checkOut);
    const waiting = await Promise.all(times(5, (guest) => server.book(`Waiting ${guest}`, checkIn, checkOut, { waitlist: true })));
    assert.deepEqual(waiting.map(({ body }) => body.status), times(5, () => "waiting"));

    // Everybody pushes in while one guest after another leaves.
    let isOver = false;
    const pushers = times(10, async () => {
      while (!isOver) assert.equal((await server.book("Pusher", checkIn, checkOut)).status, 409);
    });
    const queue = (await server.list()).slice(1);
    let current = first.body;
    for (const next of queue) {
      assert.equal((await server.request("DELETE", `/bookings/${current.id}`)).status, 200);
      current = (await server.request("GET", `/bookings/${next.id}`)).body;
      assert.equal(current.status, "confirmed");
    }
    isOver = true;
    await Promise.all(pushers);
    checkBookings(await server.list(), Date.now());
  });

  test("ends a hold after HOLD_SECONDS without being asked", async () => {
    const server = await RealServer.start({ dataDir: "holds", holdSeconds: 2 });
    const held = (await server.book("Ada", inDays(20), inDays(22), { hold: true })).body;
    const waiting = (await server.book("Bob", inDays(21), inDays(23), { waitlist: true })).body;
    const end = Date.parse(held.holdExpiresAt!);
    assert.ok(Math.abs(end - Date.now() - 2000) < 1000);

    await waitUntil(end - 800);
    assert.deepEqual((await server.request("GET", `/bookings/${held.id}`)).body, held);
    await waitUntil(end);
    assertError(await server.book("Cy", inDays(22), inDays(23)), 409);
    assert.deepEqual((await server.request("GET", `/bookings/${held.id}`)).body, { ...held, status: "expired", holdExpiresAt: null });
    assert.deepEqual((await server.request("GET", `/bookings/${waiting.id}`)).body, { ...waiting, status: "confirmed" });
    assertError(await server.request("POST", `/bookings/${held.id}/confirm`), 409);
    assertError(await server.request("DELETE", `/bookings/${held.id}`), 409);
  });

  test("keeps everything over a normal restart", async () => {
    const first = await RealServer.start({ dataDir: "restart", holdSeconds: 3600 });
    await first.book("Ada", inDays(20), inDays(22));
    await first.book("Bob", inDays(22), inDays(24), { hold: true });
    await first.book("Cy", inDays(23), inDays(25), { waitlist: true });
    const bookings = await first.list();
    await first.stop();

    const second = await RealServer.start({ dataDir: "restart", holdSeconds: 5 });
    assert.deepEqual(await second.list(), bookings);
  });

  test("loses no promised booking when it is killed under load", async () => {
    const dataDir = "power-cut";
    const promised: string[] = [];
    for (let round = 0; round < 3; round++) {
      const server = await RealServer.start({ dataDir });
      const guests = times(40, async (guest) => {
        const start = 1 + round * 50 + guest;
        const { status, body } = await server.book(`Guest ${guest}`, inDays(start), inDays(start + 1));
        assert.equal(status, 201);
        promised.push(body.id);
        if (promised.length === round * 40 + 15) await server.kill();
      });
      await Promise.allSettled(guests);
      await server.kill();
    }

    const server = await RealServer.start({ dataDir });
    const bookings = await server.list();
    const kept = new Set(bookings.map(({ id }) => id));
    assert.ok(promised.length >= 45);
    for (const id of promised) assert.ok(kept.has(id), `${id} was answered with 201 but is gone`);
    checkBookings(bookings, Date.now());
  });

  test("lets holds run out one by one while it is switched off", async () => {
    const dataDir = "holiday";
    const first = await RealServer.start({ dataDir, holdSeconds: 600 });
    await first.book("Ends first", inDays(1), inDays(3), { hold: true });
    await first.stop();
    const second = await RealServer.start({ dataDir, holdSeconds: 7200 });
    await second.book("Ends second", inDays(3), inDays(5), { hold: true });
    await second.book("Needs both", inDays(1), inDays(5), { waitlist: true });
    await second.book("Needs the first", inDays(2), inDays(3), { waitlist: true });
    await second.kill();

    // Ten days later all these stays have passed, but the list was served when the holds ended.
    const muchLater = await RealServer.start({ dataDir, clockAheadMs: 10 * DAY });
    const bookings = await muchLater.list();
    assert.deepEqual(
      bookings.map(({ guestName, status }) => `${guestName}: ${status}`),
      ["Ends first: expired", "Ends second: expired", "Needs both: waiting", "Needs the first: confirmed"],
    );
    assertError(await muchLater.book("Too late", inDays(9), inDays(12)), 400);
    assert.equal((await muchLater.request("DELETE", `/bookings/${bookings[3].id}`)).body.refundAmount, 0);
  });

  test("shares its folder with a second server", async () => {
    const servers = await Promise.all([1, 2].map(() => RealServer.start({ dataDir: "shared" })));
    const stays = datesBetween(inDays(10), inDays(20));
    const answers = await Promise.all(
      stays.flatMap((checkIn) => times(6, (guest) => servers[guest % 2].book("Guest", checkIn, addDays(checkIn, 1)))),
    );
    assert.equal(answers.filter(({ status }) => status === 201).length, stays.length);
    assert.equal(answers.filter(({ status }) => status === 409).length, stays.length * 5);
    assert.deepEqual(await servers[0].list(), await servers[1].list());
  });
});
