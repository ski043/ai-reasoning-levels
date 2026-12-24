/** Talks to the built app over HTTP, the way the hotel does. Run `npm run build` first. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { dayOf, formatDate, parseDate } from "../lib/shared/dates.ts";
import type { Booking, Night, RoomInfo } from "../lib/shared/types.ts";
import { Hotel, sleep } from "./server.ts";

const HOLD_SECONDS = 2;
const today = dayOf(Date.now());
const day = (offset: number) => formatDate(today + offset);
const stay = (from: number, to: number) => ({ checkIn: day(from), checkOut: day(to) });

const folders: string[] = [];
function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "room-"));
  folders.push(folder);
  return join(folder, "does", "not", "exist", "yet");
}

const KEYS = ["id", "guestName", "checkIn", "checkOut", "totalPrice", "status", "holdExpiresAt", "refundAmount"];

function checkNoDoubleBooking(bookings: Booking[]) {
  const nights = new Map<number, string>();
  for (const booking of bookings) {
    if (booking.status !== "held" && booking.status !== "confirmed") continue;
    for (let night = parseDate(booking.checkIn)!; night < parseDate(booking.checkOut)!; night++) {
      assert.ok(!nights.has(night), `${formatDate(night)} is booked twice`);
      nights.set(night, booking.id);
    }
  }
}

after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe("the booking API", { concurrency: true }, () => {
  let hotel: Hotel;
  let price = 0;

  const book = (body: object) => hotel.call<Booking>("POST", "/api/bookings", body);
  const read = async (id: string) => (await hotel.call<Booking>("GET", `/api/bookings/${id}`)).body;
  const refused = (answer: { status: number; body: unknown }, status: number, what = "") => {
    assert.equal(answer.status, status, what);
    const { error, ...rest } = answer.body as { error: unknown };
    assert.ok(typeof error === "string" && error.length > 5, what);
    assert.deepEqual(rest, {}, what);
  };

  before(async () => {
    const folder = newFolder();
    hotel = await Hotel.open({ DATA_DIR: folder, HOLD_SECONDS: String(HOLD_SECONDS) });
    assert.ok(existsSync(folder), "DATA_DIR is created");
    price = (await hotel.call<RoomInfo>("GET", "/api/room")).body.pricePerNight;
  });
  after(() => hotel.stop());

  test("GET /api/room", async () => {
    const { status, body, headers } = await hotel.call<RoomInfo>("GET", "/api/room");
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["description", "name", "pricePerNight"]);
    assert.ok(Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
    assert.match(headers.get("content-type")!, /application\/json/);
  });

  test("the page itself may be framed and fills the window", async () => {
    const response = await fetch(hotel.url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-frame-options"), null);
    assert.equal(response.headers.get("content-security-policy"), null);
  });

  test("a booking has exactly the documented shape", async () => {
    const { status, body } = await book({ guestName: "  Ada Lovelace ", ...stay(400, 403) });
    assert.equal(status, 201);
    assert.deepEqual(Object.keys(body).sort(), [...KEYS].sort());
    assert.deepEqual(body, {
      id: body.id,
      guestName: "Ada Lovelace",
      ...stay(400, 403),
      totalPrice: 3 * price,
      status: "confirmed",
      holdExpiresAt: null,
      refundAmount: 0,
    });
    assert.deepEqual(await read(body.id), body);
  });

  test("availability lists every night in order, without the last", async () => {
    await book({ guestName: "A", ...stay(411, 413) });
    const path = (from: string, to: string) => `/api/availability?from=${from}&to=${to}`;
    const { status, body } = await hotel.call<{ nights: Night[] }>("GET", path(day(410), day(415)));
    assert.equal(status, 200);
    assert.deepEqual(body, {
      nights: [true, false, false, true, true].map((available, i) => ({ date: day(410 + i), available })),
    });
    assert.deepEqual((await hotel.call("GET", path(day(410), day(410)))).body, { nights: [] });
    for (const bad of [
      "", "?from=2027-01-01", "?to=2027-01-01", "?from=&to=", "?from=2027-02-30&to=2027-03-02",
      "?from=2027-03-02&to=2027-03-01", "?from=yesterday&to=today", "?from=2027-3-1&to=2027-3-4",
      "?from=0001-01-01&to=9999-12-31",
    ]) {
      refused(await hotel.call("GET", `/api/availability${bad}`), 400, bad);
    }
  });

  test("invalid bookings are refused and leave no trace", async () => {
    const good = { guestName: "Nobody", ...stay(420, 422) };
    const bad: Array<[string, unknown]> = [
      ["no body", ""],
      ["not JSON", "{nope"],
      ["an array", []],
      ["null", "null"],
      ["a string", '"hello"'],
      ["no name", { ...good, guestName: undefined }],
      ["empty name", { ...good, guestName: "" }],
      ["blank name", { ...good, guestName: "  \t " }],
      ["numeric name", { ...good, guestName: 7 }],
      ["long name", { ...good, guestName: "x".repeat(101) }],
      ["no checkIn", { ...good, checkIn: undefined }],
      ["no checkOut", { ...good, checkOut: undefined }],
      ["null checkIn", { ...good, checkIn: null }],
      ["impossible date", { ...good, checkIn: "2027-02-29", checkOut: "2027-03-02" }],
      ["date with time", { ...good, checkIn: `${good.checkIn}T00:00:00Z` }],
      ["numeric date", { ...good, checkIn: 20270101 }],
      ["yesterday", { ...good, ...stay(-1, 2) }],
      ["no nights", { ...good, ...stay(420, 420) }],
      ["backwards", { ...good, ...stay(422, 420) }],
      ["31 nights", { ...good, ...stay(420, 451) }],
      ["hold and waitlist", { ...good, hold: true, waitlist: true }],
      ["hold as text", { ...good, hold: "true" }],
      ["waitlist as number", { ...good, waitlist: 1 }],
      ["huge body", { ...good, padding: "x".repeat(100_000) }],
    ];
    for (const [what, body] of bad) refused(await hotel.call("POST", "/api/bookings", body), 400, what);
    const { bookings } = (await hotel.call<{ bookings: Booking[] }>("GET", "/api/bookings")).body;
    assert.ok(!bookings.some((booking) => booking.guestName === "Nobody"));
  });

  test("the edges of a valid booking are accepted", async () => {
    const names = ["x".repeat(100), `  ${"y".repeat(100)}  `, "🐋".repeat(100), "O'Brien; DROP TABLE nights;--", "李小龍"];
    for (const [index, guestName] of names.entries()) {
      const { status, body } = await book({ guestName, ...stay(430 + index, 431 + index) });
      assert.equal(status, 201, guestName);
      assert.equal(body.guestName, guestName.trim());
    }
    assert.equal((await book({ guestName: "month", ...stay(440, 470), hold: false, waitlist: false })).status, 201);
  });

  test("the hotel sets the price", async () => {
    const { status, body } = await book({ guestName: "Haggler", ...stay(480, 482), totalPrice: 1, pricePerNight: 1, status: "held", refundAmount: 5 });
    assert.equal(status, 201);
    assert.equal(body.totalPrice, 2 * price);
    assert.equal(body.status, "confirmed");
    assert.equal(body.refundAmount, 0);
    const moved = await hotel.call<Booking>("PATCH", `/api/bookings/${body.id}`, { ...stay(480, 481), totalPrice: 1 });
    assert.equal(moved.body.totalPrice, price);
  });

  test("the check-out day is free for the next guest", async () => {
    assert.equal((await book({ guestName: "A", ...stay(490, 492) })).status, 201);
    refused(await book({ guestName: "B", ...stay(491, 493) }), 409);
    assert.equal((await book({ guestName: "C", ...stay(492, 493) })).status, 201);
    assert.equal((await book({ guestName: "D", ...stay(489, 490) })).status, 201);
  });

  test("a hold can be confirmed once, and runs out on time", async () => {
    const asked = Date.now();
    const kept = (await book({ guestName: "Kept", ...stay(500, 501), hold: true })).body;
    const lost = (await book({ guestName: "Lost", ...stay(501, 502), hold: true })).body;
    assert.equal(kept.status, "held");
    assert.match(kept.holdExpiresAt!, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const length = Date.parse(kept.holdExpiresAt!) - asked;
    assert.ok(length >= HOLD_SECONDS * 1000 && length < HOLD_SECONDS * 1000 + 1000, String(length));
    refused(await book({ guestName: "B", ...stay(500, 501) }), 409);

    const confirmed = await hotel.call<Booking>("POST", `/api/bookings/${kept.id}/confirm`);
    assert.equal(confirmed.status, 200);
    assert.deepEqual(confirmed.body, { ...kept, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual((await hotel.call("POST", `/api/bookings/${kept.id}/confirm`)).body, confirmed.body);

    await sleep(Date.parse(lost.holdExpiresAt!) - Date.now() + 5);
    const { nights } = (await hotel.call<{ nights: Night[] }>("GET", `/api/availability?from=${day(501)}&to=${day(502)}`)).body;
    assert.equal(nights[0]!.available, true);
    assert.deepEqual(await read(lost.id), { ...lost, status: "expired", holdExpiresAt: null });
    refused(await hotel.call("POST", `/api/bookings/${lost.id}/confirm`), 409);
    refused(await hotel.call("DELETE", `/api/bookings/${lost.id}`), 409);
    refused(await hotel.call("PATCH", `/api/bookings/${lost.id}`, stay(501, 502)), 409);
  });

  test("moving a booking", async () => {
    const { body: booking } = await book({ guestName: "Mover", ...stay(510, 513) });
    const { body: held } = await book({ guestName: "Held", ...stay(520, 521), hold: true });
    await book({ guestName: "Wall", ...stay(516, 517) });
    const path = `/api/bookings/${booking.id}`;

    const moved = await hotel.call<Booking>("PATCH", path, stay(511, 516));
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.body, { ...booking, ...stay(511, 516), totalPrice: 5 * price });

    refused(await hotel.call("PATCH", path, stay(512, 517)), 409);
    refused(await hotel.call("PATCH", path, { checkIn: day(511) }), 400);
    refused(await hotel.call("PATCH", path, { checkOut: day(511) }), 400);
    refused(await hotel.call("PATCH", path, {}), 400);
    refused(await hotel.call("PATCH", path, stay(-1, 2)), 400);
    refused(await hotel.call("PATCH", path, stay(511, 542)), 400);
    refused(await hotel.call("PATCH", path, "nope"), 400);
    refused(await hotel.call("PATCH", "/api/bookings/nobody", stay(511, 512)), 404);
    refused(await hotel.call("PATCH", `/api/bookings/${held.id}`, stay(521, 522)), 409);
    assert.deepEqual(await read(booking.id), moved.body);
  });

  test("cancelling, with the refund the calendar gives", async () => {
    for (const [from, share] of [[600, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0]] as const) {
      const { body: booking } = await book({ guestName: `in ${from}`, ...stay(from, from + 1) });
      const path = `/api/bookings/${booking.id}`;
      const { status, body } = await hotel.call<Booking>("DELETE", path);
      assert.equal(status, 200);
      assert.deepEqual(body, { ...booking, status: "cancelled", refundAmount: Math.floor(price * share) });
      const again = await hotel.call<Booking>("DELETE", path);
      assert.equal(again.status, 200);
      assert.deepEqual(again.body, body);
      refused(await hotel.call("POST", `${path}/confirm`), 409);
      refused(await hotel.call("PATCH", path, stay(610, 611)), 409);
    }
  });

  test("the waiting list is served in order", async () => {
    const { body: guest } = await book({ guestName: "Guest", ...stay(700, 703) });
    const wait = async (guestName: string, from: number, to: number) =>
      (await book({ guestName, ...stay(from, to), waitlist: true })).body;
    const tooLong = await wait("too long", 699, 704);
    await book({ guestName: "Wall", ...stay(703, 705) });
    const first = await wait("first", 700, 702);
    const second = await wait("second", 701, 703);
    const third = await wait("third", 702, 703);
    assert.deepEqual([tooLong, first].map((b) => [b.status, b.holdExpiresAt]), [["waiting", null], ["waiting", null]]);
    refused(await hotel.call("POST", `/api/bookings/${first.id}/confirm`), 409);
    refused(await hotel.call("PATCH", `/api/bookings/${first.id}`, stay(710, 711)), 409);

    await hotel.call("DELETE", `/api/bookings/${guest.id}`);
    const now = await Promise.all([tooLong, first, second, third].map((b) => read(b.id)));
    assert.deepEqual(now.map((b) => b.status), ["waiting", "confirmed", "waiting", "confirmed"]);

    const left = await hotel.call<Booking>("DELETE", `/api/bookings/${second.id}`);
    assert.equal(left.body.status, "cancelled");
    assert.equal(left.body.refundAmount, 0);
  });

  test("unknown bookings and addresses are JSON 404s", async () => {
    for (const [method, path] of [
      ["GET", "/api/bookings/nobody"], ["DELETE", "/api/bookings/nobody"],
      ["POST", "/api/bookings/nobody/confirm"], ["GET", "/api/bookings/%F0%9F%90%8B"],
      ["GET", "/api/nothing"], ["POST", "/api/bookings/a/b/c"], ["GET", "/api"],
      // Broken %-codes, which Next.js itself cannot read.
      ["GET", "/api/bookings/%zz"], ["DELETE", "/api/bookings/%ff"], ["POST", "/api/bookings/%E0%A4%A/confirm"],
    ] as const) {
      refused(await hotel.call(method, path), 404, `${method} ${path}`);
    }
  });

  test("all bookings are listed in the order they were made", async () => {
    const made: string[] = [];
    for (let i = 0; i < 5; i++) made.push((await book({ guestName: `n${i}`, ...stay(804 - i, 805 - i) })).body.id);
    const { bookings } = (await hotel.call<{ bookings: Booking[] }>("GET", "/api/bookings")).body;
    assert.deepEqual(bookings.map((b) => b.id).filter((id) => made.includes(id)), made);
    for (const booking of bookings) {
      assert.equal(booking.totalPrice, (parseDate(booking.checkOut)! - parseDate(booking.checkIn)!) * price);
      assert.equal(booking.holdExpiresAt !== null, booking.status === "held");
    }
  });

  test("a page on another address may use the API", async () => {
    const preflight = await fetch(`${hotel.url}/api/bookings`, {
      method: "OPTIONS",
      headers: { Origin: "http://hotel.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
    });
    assert.ok(preflight.ok);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
    assert.match(preflight.headers.get("access-control-allow-methods")!, /PATCH/);
  });
});

describe("many guests at once", () => {
  test("one night goes to one guest, and the waiting list is never overtaken", async () => {
    const hotel = await Hotel.open({ DATA_DIR: newFolder(), HOLD_SECONDS: "1" });
    try {
      const book = (body: object) => hotel.call<Booking>("POST", "/api/bookings", body);
      const rush = await Promise.all(
        Array.from({ length: 150 }, (_, i) => book({ guestName: `rush ${i}`, ...stay(10, 12), hold: i % 2 === 0 })),
      );
      assert.equal(rush.filter((answer) => answer.status === 201).length, 1);
      assert.equal(rush.filter((answer) => answer.status === 409).length, 149);

      // Guests who cancel, guests who wait, and guests who try to slip in between.
      const holder = (await book({ guestName: "holder", ...stay(20, 22) })).body;
      const waiting = (await book({ guestName: "waiting", ...stay(20, 22), waitlist: true })).body;
      const answers = await Promise.all([
        ...Array.from({ length: 40 }, () => book({ guestName: "thief", ...stay(20, 21) })),
        hotel.call("DELETE", `/api/bookings/${holder.id}`),
        ...Array.from({ length: 40 }, () => book({ guestName: "thief", ...stay(21, 22) })),
      ]);
      assert.equal(answers.filter((answer) => answer.status === 201).length, 0);
      assert.equal((await hotel.call<Booking>("GET", `/api/bookings/${waiting.id}`)).body.status, "confirmed");

      // A crowd doing everything at once.
      const ids: string[] = [];
      await Promise.all(
        Array.from({ length: 30 }, async (_, guest) => {
          for (let turn = 0; turn < 12; turn++) {
            const from = 30 + ((guest * 7 + turn * 5) % 40);
            const dates = stay(from, from + 1 + ((guest + turn) % 4));
            const mode = (guest + turn) % 3;
            const made = await book({ guestName: `crowd ${guest}`, ...dates, hold: mode === 0, waitlist: mode === 1 });
            assert.ok(made.status === 201 || made.status === 409, String(made.status));
            if (made.status === 201) ids.push(made.body.id);
            const some = ids[(guest * 31 + turn * 17) % ids.length];
            if (!some) continue;
            const path = `/api/bookings/${some}`;
            const answer = await [
              () => hotel.call("PATCH", path, stay(from + 1, from + 3)),
              () => hotel.call("DELETE", path),
              () => hotel.call("POST", `${path}/confirm`),
              () => hotel.call("GET", "/api/bookings"),
            ][(guest + turn * 3) % 4]!();
            assert.ok(answer.status === 200 || answer.status === 409, String(answer.status));
          }
        }),
      );
      const { bookings } = (await hotel.call<{ bookings: Booking[] }>("GET", "/api/bookings")).body;
      checkNoDoubleBooking(bookings);
      assert.deepEqual(new Set(bookings.map((b) => b.id)).size, bookings.length);
      for (const id of ids) assert.ok(bookings.some((booking) => booking.id === id), "no booking is lost");
    } finally {
      await hotel.stop();
    }
  });
});

describe("crashes and restarts", () => {
  test("every answered booking survives kill -9", async () => {
    const hotel = await Hotel.open({ DATA_DIR: newFolder() });
    try {
      const answered = new Map<string, Booking>();
      let open = true;
      const guests = Array.from({ length: 8 }, async (_, guest) => {
        for (let i = 0; open; i++) {
          const from = guest * 400 + i;
          try {
            const { status, body } = await hotel.call<Booking>("POST", "/api/bookings", { guestName: `g${guest}`, ...stay(from, from + 1), hold: i % 3 === 0 });
            if (status === 201) answered.set(body.id, body);
          } catch {
            return; // The app died with this request in flight.
          }
        }
      });
      await sleep(400);
      await hotel.stop("SIGKILL");
      open = false;
      await Promise.all(guests);
      assert.ok(answered.size > 20, `only ${answered.size} bookings were made`);

      await hotel.start();
      const { bookings } = (await hotel.call<{ bookings: Booking[] }>("GET", "/api/bookings")).body;
      const found = new Map(bookings.map((booking) => [booking.id, booking]));
      for (const [id, booking] of answered) assert.deepEqual(found.get(id), booking);
      checkNoDoubleBooking(bookings);
    } finally {
      await hotel.stop();
    }
  });

  test("holds run out in order while the app is not running", async () => {
    const hotel = await Hotel.open({ DATA_DIR: newFolder(), HOLD_SECONDS: "1.5" });
    try {
      const book = async (guestName: string, from: number, to: number, extra: object) =>
        (await hotel.call<Booking>("POST", "/api/bookings", { guestName, ...stay(from, to), ...extra })).body;
      const h1 = await book("h1", 1, 2, { hold: true });
      await sleep(150);
      const h2 = await book("h2", 2, 3, { hold: true });
      const both = await book("both", 1, 3, { waitlist: true });
      const early = await book("early", 1, 2, { waitlist: true });
      const late = await book("late", 2, 3, { waitlist: true });
      await hotel.stop("SIGTERM");
      await sleep(Math.max(0, Date.parse(h2.holdExpiresAt!) - Date.now()) + 50);
      await hotel.start();
      const { bookings } = (await hotel.call<{ bookings: Booking[] }>("GET", "/api/bookings")).body;
      assert.deepEqual(
        [h1, h2, both, early, late].map((b) => bookings.find(({ id }) => id === b.id)!.status),
        ["expired", "expired", "waiting", "confirmed", "confirmed"],
      );
    } finally {
      await hotel.stop();
    }
  });

  test("a restart does not extend a hold", async () => {
    const hotel = await Hotel.open({ DATA_DIR: newFolder(), HOLD_SECONDS: "30" });
    try {
      const { body: held } = await hotel.call<Booking>("POST", "/api/bookings", { guestName: "H", ...stay(1, 2), hold: true });
      await hotel.stop();
      await hotel.start();
      assert.deepEqual((await hotel.call<Booking>("GET", `/api/bookings/${held.id}`)).body, held);
    } finally {
      await hotel.stop();
    }
  });
});
