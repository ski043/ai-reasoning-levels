// A black-box check of SPEC.md, sentence by sentence, over HTTP against the real production server.
// It was written from the specification alone and knows nothing about how the rooms are booked inside.
import assert from "node:assert/strict";
import { request as rawRequest } from "node:http";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { NO_BUILD, RealServer, SteeredClock, cleanUp } from "./support/realServer.ts";
import { SpecModel, addDays, nightsOf } from "./support/specModel.mjs";

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const DAY = 24 * HOUR;
const BOOKING_FIELDS = ["checkIn", "checkOut", "guestName", "holdExpiresAt", "id", "refundAmount", "status", "totalPrice"];

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const statusesOf = (answers) => answers.map((answer) => answer.status);
const shuffled = (list) => list.map((item) => [Math.random(), item]).sort(([a], [b]) => a - b).map(([, item]) => item);

/** Every refusal has the status, is JSON, and says something in words under "error" and nothing else. */
function assertRefused(answer, status, what = "") {
  assert.equal(answer.status, status, `${what} ${JSON.stringify(answer.body)}`);
  assert.match(answer.headers.get("content-type"), /^application\/json/);
  assert.deepEqual(Object.keys(answer.body), ["error"]);
  assert.match(answer.body.error, /^[A-Z].* .*[.!?]$/s, `A guest cannot understand: ${answer.body.error}`);
}

function assertBooking(answer, status, expected) {
  assert.equal(answer.status, status, JSON.stringify(answer.body));
  assert.match(answer.headers.get("content-type"), /^application\/json/);
  assert.deepEqual(Object.keys(answer.body).sort(), BOOKING_FIELDS);
  for (const [field, value] of Object.entries(expected)) assert.equal(answer.body[field], value, field);
}

/** What must be true at any moment, whatever has happened before. */
function assertSoundHotel(bookings, today) {
  const taken = new Map();
  for (const booking of bookings) {
    assert.equal(booking.holdExpiresAt !== null, booking.status === "held", "holdExpiresAt is only set for holds");
    if (booking.status !== "held" && booking.status !== "confirmed") continue;
    for (const night of nightsOf(booking)) {
      assert.ok(!taken.has(night), `${night} is taken by ${taken.get(night)} and ${booking.id}`);
      taken.set(night, booking.id);
    }
  }
  for (const booking of bookings) {
    if (booking.status !== "waiting" || booking.checkIn < today) continue;
    assert.ok(nightsOf(booking).some((night) => taken.has(night)), `${booking.id} waits although its nights are free`);
  }
  return taken;
}

const freeNights = async (server, from, to) => {
  const { body } = await server.request("GET", `/availability?from=${from}&to=${to}`);
  return body.nights.filter((night) => night.available).map((night) => night.date);
};

/** Sends a request exactly as given. fetch would tidy up the path and refuse odd bodies. */
function sendRaw(server, method, path, { headers = {}, body } = {}) {
  const { hostname, port } = new URL(server.api);
  return new Promise((resolve, reject) => {
    const outgoing = rawRequest({ hostname, port, method, path: `/api${path}`, headers }, async (response) => {
      let text = "";
      for await (const chunk of response) text += chunk;
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { notJson: text };
      }
      resolve({ status: response.statusCode, headers: new Headers(response.headers), body: parsed });
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

describe("SPEC.md", { skip: NO_BUILD }, () => {
  after(cleanUp);

  describe("with a clock that stands at noon of 10 February 2027, in New York", () => {
    const TODAY = "2027-02-10";
    const clock = new SteeredClock("noon", `${TODAY}T12:00:00.000Z`);
    let server;
    let pricePerNight;

    before(async () => {
      server = await RealServer.start({ dataDir: "a/missing/folder with space/ü", clock, timeZone: "America/New_York" });
      pricePerNight = (await server.request("GET", "/room")).body.pricePerNight;
    });
    after(() => server.stop());

    it("starts with an empty DATA_DIR in a folder that did not exist", async () => {
      const answer = await server.request("GET", "/bookings");
      assert.equal(answer.status, 200);
      assert.deepEqual(answer.body, { bookings: [] });
    });

    it("shows a page at / that may stand in an iframe", async () => {
      const page = await fetch(new URL("/", server.api));
      assert.equal(page.status, 200);
      assert.match(page.headers.get("content-type"), /^text\/html/);
      assert.equal(page.headers.get("x-frame-options"), null);
      assert.doesNotMatch(page.headers.get("content-security-policy") ?? "", /frame-ancestors/);
    });

    it("GET /api/room", async () => {
      const { status, body } = await server.request("GET", "/room");
      assert.equal(status, 200);
      assert.deepEqual(Object.keys(body), ["name", "description", "pricePerNight"]);
      assert.ok(body.name.length > 0 && body.description.length > 0);
      assert.ok(Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
    });

    it("GET /api/availability lists every night in order, without the last date", async () => {
      const nights = async (from, to) => {
        const answer = await server.request("GET", `/availability?from=${from}&to=${to}`);
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        assert.deepEqual(Object.keys(answer.body), ["nights"]);
        return answer.body.nights;
      };
      const open = (...dates) => dates.map((date) => ({ date, available: true }));
      assert.deepEqual(await nights("2027-03-01", "2027-03-02"), open("2027-03-01"));
      assert.deepEqual(await nights("2027-12-30", "2028-01-02"), open("2027-12-30", "2027-12-31", "2028-01-01"));
      assert.deepEqual(await nights("2028-02-27", "2028-03-01"), open("2028-02-27", "2028-02-28", "2028-02-29"));
      assert.deepEqual(await nights("2027-02-27", "2027-03-01"), open("2027-02-27", "2027-02-28"));
      // The clocks change in New York on 14 March and 7 November 2027.
      assert.deepEqual(await nights("2027-03-13", "2027-03-16"), open("2027-03-13", "2027-03-14", "2027-03-15"));
      assert.deepEqual(await nights("2027-11-06", "2027-11-09"), open("2027-11-06", "2027-11-07", "2027-11-08"));
      assert.deepEqual(await nights("2020-01-01", "2020-01-02"), open("2020-01-01"));
      assert.deepEqual(await nights("2027-03-01", "2027-03-01"), []);
      const year = await nights("2028-01-01", "2029-01-01");
      assert.equal(year.length, 366);
      assert.equal(new Set(year.map((night) => night.date)).size, 366);
    });

    it("GET /api/availability refuses anything but two real dates", async () => {
      for (const query of [
        "", "?", "?from=2027-03-01", "?to=2027-03-01", "?from=&to=", "?from=2027-03-01&to=", "?from=2027-02-29&to=2027-03-02",
        "?from=2027-03-01&to=2027-03-32", "?from=2027-3-1&to=2027-03-04", "?from=tomorrow&to=2027-03-04",
        "?from=2027-03-01T00:00:00Z&to=2027-03-04", "?from=2027-03-01%00&to=2027-03-04", "?from=%ZZ&to=2027-03-04",
        "?from=%FF&to=2027-03-04", "?from=2027-03-04&to=2027-03-01", "?FROM=2027-03-01&TO=2027-03-02",
      ]) {
        assertRefused(await sendRaw(server, "GET", `/availability${query}`), 400, query);
      }
    });

    it("POST /api/bookings confirms a booking and takes up its nights but not the last date", async () => {
      const booked = await server.book("Ada Lovelace", "2027-03-01", "2027-03-04");
      assertBooking(booked, 201, {
        guestName: "Ada Lovelace", checkIn: "2027-03-01", checkOut: "2027-03-04",
        totalPrice: 3 * pricePerNight, status: "confirmed", holdExpiresAt: null, refundAmount: 0,
      });
      assert.equal(typeof booked.body.id, "string");
      assert.deepEqual((await server.request("GET", `/bookings/${booked.body.id}`)).body, booked.body);
      assert.deepEqual(await freeNights(server, "2027-02-28", "2027-03-06"), ["2027-02-28", "2027-03-04", "2027-03-05"]);

      for (const [checkIn, checkOut] of [["2027-03-01", "2027-03-04"], ["2027-02-27", "2027-03-02"], ["2027-03-03", "2027-03-05"], ["2027-03-02", "2027-03-03"], ["2027-02-20", "2027-03-20"]]) {
        assertRefused(await server.book("Too Late", checkIn, checkOut), 409);
        assertRefused(await server.book("Too Late", checkIn, checkOut, { hold: true }), 409);
      }
      // Neighbours may arrive on the day of departure and leave on the day of arrival.
      assertBooking(await server.book("Before", "2027-02-28", "2027-03-01"), 201, { totalPrice: pricePerNight });
      assertBooking(await server.book("After", "2027-03-04", "2027-03-05"), 201, { totalPrice: pricePerNight });
    });

    it("counts nights correctly over leap days, year ends and changes of the clocks", async () => {
      for (const [checkIn, checkOut, count] of [
        ["2028-02-28", "2028-03-01", 2], ["2029-02-28", "2029-03-01", 1], ["2027-12-30", "2028-01-02", 3],
        ["2027-03-13", "2027-03-15", 2], ["2027-11-06", "2027-11-08", 2], ["2028-02-29", "2028-03-01", 0],
        ["2096-02-29", "2096-03-01", 1], ["9999-12-30", "9999-12-31", 1],
      ]) {
        const answer = await server.book("Counter", checkIn, checkOut);
        if (count === 0) assertRefused(answer, 409, checkIn);
        else assertBooking(answer, 201, { totalPrice: count * pricePerNight, checkIn, checkOut });
      }
    });

    it("accepts names of 1 to 100 characters, not counting spaces at either end", async () => {
      let day = "2030-01-01";
      const nameAnswer = (guestName) => server.book(guestName, (day = addDays(day, 1)), addDays(day, 1));
      for (const name of ["A", "x".repeat(100), "Zoë Ångström", "李雷", "O'Brien; DROP TABLE bookings;--", "<b>Bo</b>", "a\nb", "null", "Family \u{1F408}\u200D\u2B1B", "\u{1F408}".repeat(100)]) {
        assertBooking(await nameAnswer(name), 201, { guestName: name });
      }
      assertBooking(await nameAnswer(`   ${"x".repeat(100)}   `), 201, { guestName: "x".repeat(100) });
      for (const name of ["", " ", "     ", "x".repeat(101), ` ${"x".repeat(101)} `, undefined, null, 7, true, ["Ada"], { first: "Ada" }]) {
        assertRefused(await nameAnswer(name), 400, `guestName ${JSON.stringify(name)}`);
      }
    });

    it("refuses invalid stays", async () => {
      const refused = [
        [undefined, "2027-04-04"], ["2027-04-01", undefined], [null, "2027-04-04"], ["2027-04-01", null], [20270401, 20270404],
        [["2027-04-01"], "2027-04-04"], ["", ""], ["2027-4-1", "2027-04-04"], ["01.04.2027", "2027-04-04"], ["2027/04/01", "2027/04/04"],
        ["2027-04-01T00:00:00Z", "2027-04-04"], [" 2027-04-01", "2027-04-04"], ["2027-04-01\n", "2027-04-04"], ["+02027-04-01", "2027-04-04"],
        ["２０２７-04-01", "2027-04-04"], ["2027-04-31", "2027-05-02"], ["2027-02-29", "2027-03-02"], ["2100-02-29", "2100-03-02"],
        ["2027-13-01", "2027-13-02"], ["2027-00-01", "2027-01-02"], ["2027-04-00", "2027-04-02"], ["2027-04-29", "2027-04-31"],
        ["0000-01-01", "0000-01-02"], ["9999-12-31", "10000-01-01"],
        ["2027-04-01", "2027-04-01"], ["2027-04-04", "2027-04-01"], ["2027-04-01", "2027-05-02"], ["2027-04-01", "2028-04-02"],
        ["2027-02-09", "2027-02-11"], ["2026-12-31", "2027-01-02"],
      ];
      for (const [checkIn, checkOut] of refused) {
        for (const extra of [{}, { hold: true }, { waitlist: true }]) {
          assertRefused(await server.book("Ada", checkIn, checkOut, extra), 400, `${checkIn} to ${checkOut}`);
        }
      }
      assertBooking(await server.book("Thirty Nights", "2027-04-01", "2027-05-01"), 201, { totalPrice: 30 * pricePerNight });
      assertBooking(await server.book("Today", TODAY, addDays(TODAY, 1)), 201, { checkIn: TODAY });
    });

    it("takes hold and waitlist only as booleans, and not both as true", async () => {
      const [checkIn, checkOut] = ["2027-05-10", "2027-05-12"];
      for (const extra of [{ hold: true, waitlist: true }, { hold: "true" }, { hold: 1 }, { hold: null }, { waitlist: "false" }, { waitlist: 0 }, { waitlist: null }, { waitlist: {} }]) {
        assertRefused(await server.book("Ada", checkIn, checkOut, extra), 400, JSON.stringify(extra));
      }
      assertBooking(await server.book("A", "2027-05-10", "2027-05-11", { hold: false, waitlist: false }), 201, { status: "confirmed" });
      assertBooking(await server.book("B", "2027-05-11", "2027-05-12", { hold: true, waitlist: false }), 201, { status: "held" });
      assertBooking(await server.book("C", "2027-05-12", "2027-05-13", { hold: false, waitlist: true }), 201, { status: "confirmed" });
    });

    it("refuses bodies that are not a JSON object, whatever they claim to be", async () => {
      const json = { "content-type": "application/json" };
      const booking = (await server.book("Mover", "2027-05-20", "2027-05-21")).body;
      for (const [method, path] of [["POST", "/bookings"], ["PATCH", `/bookings/${booking.id}`]]) {
        for (const body of [undefined, "", " ", "{", '{"guestName":"Ada",}', "null", "[]", "7", '"text"', "true", "guestName=Ada&checkIn=2027-05-22", Buffer.from([0xff, 0xfe, 0x7b]), "[".repeat(100_000)]) {
          assertRefused(await sendRaw(server, method, path, { headers: json, body }), 400, `${method} ${String(body).slice(0, 40)}`);
        }
        assertRefused(await sendRaw(server, method, path, { headers: { "content-type": "multipart/form-data; boundary=x" }, body: "--x--" }), 400);
      }
      assert.deepEqual((await server.request("GET", `/bookings/${booking.id}`)).body, booking);
    });

    it("reads a JSON body under any content type", async () => {
      let day = "2031-01-01";
      for (const contentType of ["application/json", "application/json; charset=utf-8", "text/plain", "application/vnd.hotel+json", "application/x-www-form-urlencoded", "nonsense", undefined]) {
        const body = JSON.stringify({ guestName: "Zoë", checkIn: (day = addDays(day, 1)), checkOut: addDays(day, 1), wish: "a cat" });
        const answer = await sendRaw(server, "POST", "/bookings", { headers: contentType ? { "content-type": contentType } : {}, body });
        assertBooking(answer, 201, { guestName: "Zoë" });
      }
    });

    it("answers 404 for bookings that do not exist, however odd the id", async () => {
      const stay = JSON.stringify({ checkIn: "2027-06-01", checkOut: "2027-06-02" });
      for (const id of [
        "nope", "0", "1", "-1", "null", "00000000-0000-4000-8000-000000000000", "x".repeat(3000), "%20", "%00", "%0A", "a%2Fb",
        "%27%20OR%201%3D1", "%F0%9F%90%88", "%", "%Z", "%ZZ", "%E0%A4%A", "%FF", "%C0%AF", "%ED%A0%80", "a%", "caf%E9", "[id]", "~", "__proto__", "constructor",
      ]) {
        assertRefused(await sendRaw(server, "GET", `/bookings/${id}`), 404, `GET ${id}`);
        assertRefused(await sendRaw(server, "DELETE", `/bookings/${id}`), 404, `DELETE ${id}`);
        assertRefused(await sendRaw(server, "POST", `/bookings/${id}/confirm`), 404, `confirm ${id}`);
        assertRefused(await sendRaw(server, "PATCH", `/bookings/${id}`, { headers: { "content-type": "application/json" }, body: stay }), 404, `PATCH ${id}`);
      }
      const { id } = (await server.list())[0];
      for (const near of [id.toUpperCase(), `${id}0`, id.slice(1), `%20${id}`, `${id}%00`]) {
        assertRefused(await sendRaw(server, "GET", `/bookings/${near}`), 404, near);
      }
    });

    it("answers 404 with an error in words for unknown paths of the API", async () => {
      const { id } = (await server.list())[0];
      for (const path of ["", "/nothing", "/rooms", "/bookings/a/b/c", `/bookings/${id}/cancel`, "/room/1", "/%ZZ", "/%FF/x"]) {
        assertRefused(await sendRaw(server, "GET", path), 404, path);
      }
    });

    it("POST /api/bookings/{id}/confirm", async () => {
      const book = (name, extra) => server.book(name, "2027-06-10", "2027-06-12", extra);
      const confirm = (id, body) => server.request("POST", `/bookings/${id}/confirm`, body);
      const held = await book("Holder", { hold: true });
      assertBooking(held, 201, { status: "held", totalPrice: 2 * pricePerNight, refundAmount: 0, holdExpiresAt: new Date(clock.now + 600 * SECOND).toISOString() });
      assert.deepEqual(await freeNights(server, "2027-06-10", "2027-06-12"), []);
      const waiting = await book("Waiter", { waitlist: true });
      assertRefused(await confirm(waiting.body.id), 409);

      const confirmed = await confirm(held.body.id);
      assertBooking(confirmed, 200, { ...held.body, status: "confirmed", holdExpiresAt: null });
      const again = await confirm(held.body.id, "this is no JSON");
      assertBooking(again, 200, confirmed.body);

      const cancelled = await server.request("DELETE", `/bookings/${waiting.body.id}`);
      assertRefused(await confirm(waiting.body.id), 409);
      assert.deepEqual((await server.request("GET", `/bookings/${waiting.body.id}`)).body, cancelled.body);
    });

    it("serves the waiting list from oldest to newest whenever nights become free", async () => {
      const day = (offset) => addDays("2027-10-01", offset);
      const statuses = async (bookings) => {
        const list = await server.list();
        return bookings.map(({ id }) => list.find((booking) => booking.id === id).status);
      };
      const book = async (from, to, extra) => (await server.book(`Night ${from} to ${to}`, day(from), day(to), extra)).body;
      const queue = async (...stays) => {
        const waiting = [];
        for (const [from, to] of stays) waiting.push(await book(from, to, { waitlist: true }));
        assert.deepEqual(await statuses(waiting), stays.map(() => "waiting"));
        return waiting;
      };

      const first = await book(0, 3);
      const second = await book(3, 6);
      const guests = await queue([2, 4], [0, 1], [0, 2], [1, 3], [4, 6]);
      await server.request("DELETE", `/bookings/${first.id}`);
      // The oldest still does not fit and is skipped, the third comes too late for night 0.
      assert.deepEqual(await statuses(guests), ["waiting", "confirmed", "waiting", "confirmed", "waiting"]);
      await server.request("PATCH", `/bookings/${second.id}`, { checkIn: day(5), checkOut: day(8) });
      assert.deepEqual(await statuses(guests), ["waiting", "confirmed", "waiting", "confirmed", "waiting"]);
      await server.request("DELETE", `/bookings/${guests[3].id}`);
      // Night 1 to 5 are free: the oldest has kept its place and takes 2 and 3.
      assert.deepEqual(await statuses(guests), ["confirmed", "confirmed", "waiting", "cancelled", "waiting"]);
      await server.request("PATCH", `/bookings/${second.id}`, { checkIn: day(6), checkOut: day(8) });
      assert.deepEqual(await statuses(guests), ["confirmed", "confirmed", "waiting", "cancelled", "confirmed"]);

      const held = await book(10, 12, { hold: true });
      const [older, newer] = await queue([10, 12], [11, 12]);
      clock.advance(600 * SECOND);
      assertRefused(await server.book("Newcomer", day(11), day(12)), 409);
      assert.deepEqual(await statuses([held, older, newer]), ["expired", "confirmed", "waiting"]);
    });

    it("PATCH /api/bookings/{id} moves a confirmed booking", async () => {
      const move = (id, body) => server.request("PATCH", `/bookings/${id}`, body);
      const one = (await server.book("One", "2027-07-01", "2027-07-04")).body;
      const two = (await server.book("Two", "2027-07-06", "2027-07-08")).body;

      const moved = await move(one.id, { checkIn: "2027-07-02", checkOut: "2027-07-06" });
      assertBooking(moved, 200, { ...one, checkIn: "2027-07-02", checkOut: "2027-07-06", totalPrice: 4 * pricePerNight });
      assert.deepEqual(await freeNights(server, "2027-07-01", "2027-07-09"), ["2027-07-01", "2027-07-08"]);
      assertBooking(await move(one.id, { checkIn: "2027-07-02", checkOut: "2027-07-06" }), 200, moved.body);
      assertBooking(await move(one.id, { checkIn: "2027-07-02", checkOut: "2027-07-06", guestName: "Thief", status: "held", id: "x" }), 200, moved.body);

      assertRefused(await move(one.id, { checkIn: "2027-07-05", checkOut: "2027-07-07" }), 409);
      for (const body of [
        {}, { checkIn: "2027-07-01" }, { checkOut: "2027-07-03" }, { checkIn: "2027-07-01", checkOut: null }, { checkIn: "2027-07-03", checkOut: "2027-07-03" },
        { checkIn: "2027-07-03", checkOut: "2027-07-01" }, { checkIn: "2027-07-01", checkOut: "2027-08-01" }, { checkIn: "2027-02-09", checkOut: "2027-02-12" },
        { checkIn: "2027-02-30", checkOut: "2027-03-02" }, { checkIn: 1, checkOut: 2 },
      ]) {
        assertRefused(await move(one.id, body), 400, JSON.stringify(body));
      }
      assert.deepEqual((await server.request("GET", `/bookings/${one.id}`)).body, moved.body, "refused moves change nothing");
      assert.deepEqual((await server.request("GET", `/bookings/${two.id}`)).body, two);

      const held = (await server.book("Held", "2027-07-10", "2027-07-11", { hold: true })).body;
      const waiting = (await server.book("Waiting", "2027-07-10", "2027-07-11", { waitlist: true })).body;
      const cancelled = (await server.request("DELETE", `/bookings/${two.id}`)).body;
      for (const booking of [held, waiting, cancelled]) {
        assertRefused(await move(booking.id, { checkIn: "2027-07-20", checkOut: "2027-07-21" }), 409, booking.status);
        assert.deepEqual((await server.request("GET", `/bookings/${booking.id}`)).body, booking);
      }
    });

    it("DELETE /api/bookings/{id} refunds by the days until check-in", async () => {
      // An odd number of nights shows that half of the price is a whole number of cents.
      for (const [days, nights, share] of [[1, 1, 0], [2, 1, 0.5], [3, 3, 0.5], [6, 1, 0.5], [7, 1, 1], [8, 3, 1], [900, 30, 1]]) {
        const checkIn = addDays(TODAY, days);
        const { body: booking } = await server.book("Refund", checkIn, addDays(checkIn, nights));
        assert.equal(booking.status, "confirmed", JSON.stringify(booking));
        const refundAmount = Math.floor(nights * pricePerNight * share);
        const cancelled = await server.request("DELETE", `/bookings/${booking.id}`);
        assertBooking(cancelled, 200, { ...booking, status: "cancelled", refundAmount });
        assertBooking(await server.request("DELETE", `/bookings/${booking.id}`), 200, cancelled.body);
      }
      const today = (await server.list()).find((booking) => booking.checkIn === TODAY && booking.status === "confirmed");
      assertBooking(await server.request("DELETE", `/bookings/${today.id}`), 200, { status: "cancelled", refundAmount: 0 });

      const held = (await server.book("Held", "2027-09-01", "2027-09-02", { hold: true })).body;
      const waiting = (await server.book("Waiting", "2027-09-01", "2027-09-02", { waitlist: true })).body;
      assertBooking(await server.request("DELETE", `/bookings/${waiting.id}`), 200, { ...waiting, status: "cancelled", refundAmount: 0 });
      assertBooking(await server.request("DELETE", `/bookings/${held.id}`), 200, { ...held, status: "cancelled", refundAmount: 0, holdExpiresAt: null });
      assert.deepEqual(await freeNights(server, "2027-09-01", "2027-09-02"), ["2027-09-01"]);
    });

    it("GET /api/bookings lists bookings of every status in the order of creation", async () => {
      const { status, body } = await server.request("GET", "/bookings");
      assert.equal(status, 200);
      assert.deepEqual(Object.keys(body), ["bookings"]);
      const statuses = new Set(body.bookings.map((booking) => booking.status));
      assert.deepEqual([...statuses].sort(), ["cancelled", "confirmed", "expired", "held", "waiting"]);
      const names = body.bookings.map((booking) => booking.guestName);
      assert.ok(names.indexOf("Ada Lovelace") === 0 && names.indexOf("Mover") < names.indexOf("Holder") && names.indexOf("Holder") < names.indexOf("Waiter"));
      assertSoundHotel(body.bookings, TODAY);
    });

    it("keeps everything when it is started again with the same DATA_DIR", async () => {
      const everything = await server.list();
      await server.stop();
      server = await RealServer.start({ dataDir: "a/missing/folder with space/ü", clock });
      assert.deepEqual(await server.list(), everything);
    });
  });

  describe("time", () => {
    it("ends a hold at exactly holdExpiresAt, in every kind of answer", async () => {
      const clock = new SteeredClock("exact", "2027-02-10T12:00:00.123Z");
      const server = await RealServer.start({ dataDir: "exact", clock, holdSeconds: 90 });
      const looks = [
        ["GET one", (id) => server.request("GET", `/bookings/${id}`), 200, 200],
        ["GET list", async () => server.request("GET", "/bookings"), 200, 200],
        ["availability", (id, stay) => server.request("GET", `/availability?from=${stay[0]}&to=${stay[1]}`), 200, 200],
        ["confirm", (id) => server.request("POST", `/bookings/${id}/confirm`), 200, 409],
        ["cancel", (id) => server.request("DELETE", `/bookings/${id}`), 200, 409],
        ["move", (id) => server.request("PATCH", `/bookings/${id}`, { checkIn: "2029-01-01", checkOut: "2029-01-02" }), 409, 409],
        ["book", (id, stay) => server.book("New", ...stay), 409, 201],
        ["hold", (id, stay) => server.book("New", ...stay, { hold: true }), 409, 201],
        ["waitlist", (id, stay) => server.book("New", ...stay, { waitlist: true }), 201, 201],
      ];
      let checkIn = "2027-05-01";
      for (const [name, look, statusBefore, statusAfter] of looks) {
        for (const late of [false, true]) {
          checkIn = addDays(checkIn, 3);
          const stay = [checkIn, addDays(checkIn, 1)];
          const { body: held } = await server.book("Holder", ...stay, { hold: true });
          assert.equal(held.holdExpiresAt, new Date(clock.now + 90 * SECOND).toISOString());
          clock.advance(90 * SECOND - (late ? 0 : 1));
          const answer = await look(held.id, stay);
          assert.equal(answer.status, late ? statusAfter : statusBefore, `${name}, ${late ? "at" : "1 ms before"} the end: ${JSON.stringify(answer.body)}`);
          if (name === "GET one") assert.equal(answer.body.status, late ? "expired" : "held");
          if (name === "GET one") assert.equal(answer.body.holdExpiresAt, late ? null : held.holdExpiresAt);
          if (name === "GET list") assert.equal(answer.body.bookings.at(-1).status, late ? "expired" : "held");
          if (name === "availability") assert.deepEqual(answer.body.nights, [{ date: checkIn, available: late }]);
          if (name === "waitlist") assert.equal(answer.body.status, late ? "confirmed" : "waiting");
        }
      }
      await server.stop();
    });

    it("starts a new day at midnight UTC", async () => {
      const clock = new SteeredClock("midnight", "2027-12-31T23:59:59.999Z");
      const server = await RealServer.start({ dataDir: "midnight", clock, timeZone: "America/New_York" });
      const booking = (await server.book("Next Week", "2028-01-07", "2028-01-08")).body;
      const later = (await server.book("Half", "2028-01-02", "2028-01-03")).body;
      assertBooking(await server.book("Last Minute", "2027-12-31", "2028-01-01"), 201, { totalPrice: later.totalPrice });
      clock.advance(1);
      assertRefused(await server.book("Too Late", "2027-12-31", "2028-01-01", { waitlist: true }), 400);
      assertBooking(await server.request("DELETE", `/bookings/${booking.id}`), 200, { refundAmount: Math.floor(booking.totalPrice / 2) });
      assertBooking(await server.request("DELETE", `/bookings/${later.id}`), 200, { refundAmount: 0 });
      assertBooking(await server.book("New Year", "2028-01-01", "2028-01-02"), 201, { checkIn: "2028-01-01" });
      await server.stop();
    });

    it("treats holds that ended while the app was off as if it had been running", async () => {
      const clock = new SteeredClock("off", "2027-04-30T23:55:00.000Z");
      let server = await RealServer.start({ dataDir: "off", clock });
      const names = {};
      const book = async (name, ...stay) => {
        const { body } = await server.book(name, ...stay);
        names[body.id] = name;
        clock.advance(SECOND);
        return body;
      };
      // These holds end at 00:05:00, 00:05:01, 00:05:02 and so on, just after midnight.
      await book("hold 10-12", "2027-05-10", "2027-05-12", { hold: true });
      await book("hold 12-14", "2027-05-12", "2027-05-14", { hold: true });
      await book("hold 30 April", "2027-04-30", "2027-05-01", { hold: true });
      await book("older wants 11-13", "2027-05-11", "2027-05-13", { waitlist: true });
      await book("newer wants 10-12", "2027-05-10", "2027-05-12", { waitlist: true });
      await book("newest wants 12-13", "2027-05-12", "2027-05-13", { waitlist: true });
      await book("wants 30 April", "2027-04-30", "2027-05-01", { waitlist: true });
      await server.kill();
      clock.set("2027-06-20T00:00:00.000Z");
      server = await RealServer.start({ dataDir: "off", clock });
      const outcome = Object.fromEntries((await server.list()).map((booking) => [names[booking.id], booking.status]));
      assert.deepEqual(outcome, {
        "hold 10-12": "expired", "hold 12-14": "expired", "hold 30 April": "expired",
        "older wants 11-13": "waiting", // At 00:05:00 the 12th was still held, at 00:05:01 the 11th was taken.
        "newer wants 10-12": "confirmed",
        "newest wants 12-13": "confirmed",
        "wants 30 April": "waiting", // Its hold ended on 1 May.
      });
      // Nobody may be confirmed for a stay that has begun, not even when its nights are freed again.
      await server.request("DELETE", `/bookings/${Object.keys(names).find((id) => names[id] === "newer wants 10-12")}`);
      assert.equal((await server.list()).find((booking) => names[booking.id] === "older wants 11-13").status, "waiting");
      await server.stop();
    });

    it("agrees with a plain model of the specification in a long random history", async () => {
      const clock = new SteeredClock("model", "2027-12-20T21:00:00.000Z");
      const start = () => RealServer.start({ dataDir: "model", clock, holdSeconds: 12 * 3600 });
      let server = await start();
      const model = new SpecModel((await server.request("GET", "/room")).body.pricePerNight, 12 * HOUR, clock.now);
      const below = (limit) => Math.floor(Math.random() * limit);
      const pick = (list) => list[below(list.length)];
      const chance = (probability) => Math.random() < probability;
      const randomStay = () => {
        const checkIn = addDays(model.today, below(8) - (chance(0.1) ? 1 : 0));
        return { checkIn, checkOut: addDays(checkIn, chance(0.05) ? 0 : 1 + below(3)) };
      };
      const book = (extra) => ["POST", "/bookings", { guestName: "Guest", ...randomStay(), ...extra }];

      const history = [];
      // It is only worth something if every way to a free night has been in it several times.
      const isComplete = () => Object.values(model.served).every((count) => count >= 3);
      while (history.length < 300 || !isComplete()) {
        assert.ok(history.length < 2000, `too few waiting guests were served: ${JSON.stringify(model.served)}`);
        clock.advance(chance(0.3) ? 0 : chance(0.02) ? 2 * DAY : below(3 * HOUR));
        if (chance(0.01)) {
          await server.kill();
          clock.advance(below(DAY));
          server = await start();
        }
        model.passTime(clock.now);

        const recent = pick(model.bookings.slice(-25)) ?? { id: "nobody" };
        const confirmed = pick(model.bookings.filter(({ status, checkIn }) => status === "confirmed" && checkIn >= model.today)) ?? recent;
        const [method, path, body] = pick([
          book({}), book({ hold: true }), book({ hold: true }), book({ waitlist: true }), book({ waitlist: true }),
          ["POST", `/bookings/${recent.id}/confirm`],
          ["PATCH", `/bookings/${pick([recent, confirmed]).id}`, randomStay()],
          ["DELETE", `/bookings/${recent.id}`], ["DELETE", `/bookings/${confirmed.id}`],
        ]);
        history.push(`${new Date(clock.now).toISOString()} ${method} ${path} ${JSON.stringify(body)}`);
        const answer = await server.request(method, path, body);
        const expected = model.answer(method, path, body, answer.body.id);
        const story = history.slice(-40).join("\n");
        assert.equal(answer.status, expected.status, `${story}\n${JSON.stringify(answer.body)}`);
        if (expected.booking) assert.deepEqual(answer.body, expected.booking, story);
        if (history.length % 5 === 0) assert.deepEqual(await server.list(), model.bookings, story);
        if (history.length % 5 === 1) assert.deepEqual(await freeNights(server, model.today, addDays(model.today, 12)), model.freeNights(12), story);
      }
      await server.stop();
    });
  });

  describe("many guests at once, on two servers with the same DATA_DIR", () => {
    let servers;
    const today = new Date().toISOString().slice(0, 10);
    const start = addDays(today, 30);
    const dayOf = (offset) => addDays(start, offset);
    const either = () => servers[Math.random() < 0.5 ? 0 : 1];

    before(async () => {
      servers = await Promise.all([0, 1].map(() => RealServer.start({ dataDir: "crowd", holdSeconds: 3 })));
    });
    after(() => Promise.all(servers.map((server) => server.stop())));

    it("gives the same nights to one guest only, and both servers know at once", async () => {
      const answers = await Promise.all(Array.from({ length: 200 }, (_, guest) =>
        either().book(`Racer ${guest}`, dayOf(guest % 3), dayOf(3 + (guest % 2)), { hold: guest % 5 === 0 })));
      assert.equal(answers.filter((answer) => answer.status === 201).length, 1, String(statusesOf(answers)));
      for (const answer of answers) if (answer.status !== 201) assertRefused(answer, 409);
      const winner = answers.find((answer) => answer.status === 201).body;
      for (const server of servers) assert.equal((await server.list()).at(-1).id, winner.id);
    });

    it("serves the waiting list strictly in order while newcomers push in", async () => {
      const stay = [dayOf(50), dayOf(52)];
      const queue = [(await servers[0].book("Queue 0", ...stay)).body];
      for (let guest = 1; guest <= 25; guest++) queue.push((await servers[guest % 2].book(`Queue ${guest}`, ...stay, { waitlist: true })).body);
      let pushing = true;
      const pushers = Array.from({ length: 12 }, async (_, guest) => {
        while (pushing) assertRefused(await either().book(`Pusher ${guest}`, dayOf(51), dayOf(53), { hold: guest % 2 === 0 }), 409);
      });
      for (const [place, guest] of queue.entries()) {
        const current = await either().request("GET", `/bookings/${guest.id}`);
        assert.equal(current.body.status, "confirmed", `Place ${place} was skipped`);
        // The last one stays, so that the pushers never have a right to the nights.
        if (place < queue.length - 1) assert.equal((await either().request("DELETE", `/bookings/${guest.id}`)).status, 200);
      }
      pushing = false;
      await Promise.all(pushers);
    });

    it("stays sound through hundreds of simultaneous bookings, holds, moves, confirmations and cancellations", async () => {
      const guests = async (guest) => {
        const server = either();
        const checkIn = dayOf(100 + Math.floor(Math.random() * 25));
        const stay = [checkIn, addDays(checkIn, 1 + Math.floor(Math.random() * 4))];
        const booked = await server.book(`Crowd ${guest}`, ...stay, shuffled([{}, { hold: true }, { waitlist: true }, { waitlist: true }])[0]);
        const answers = [booked];
        if (booked.status === 201) {
          const other = dayOf(100 + Math.floor(Math.random() * 25));
          const steps = [
            () => either().request("PATCH", `/bookings/${booked.body.id}`, { checkIn: other, checkOut: addDays(other, 2) }),
            () => either().request("POST", `/bookings/${booked.body.id}/confirm`),
            () => either().request("DELETE", `/bookings/${booked.body.id}`),
          ];
          answers.push(...(await Promise.all(shuffled(steps).slice(0, 2).map((step) => step()))));
        }
        return answers;
      };
      const watching = Array.from({ length: 25 }, async (_, round) => {
        await pause(round * 20);
        assertSoundHotel(await either().list(), today);
      });
      const answers = (await Promise.all(Array.from({ length: 400 }, (_, guest) => guests(guest)))).flat();
      await Promise.all(watching);
      for (const answer of answers) {
        assert.ok([200, 201, 409].includes(answer.status), JSON.stringify(answer.body));
        if (answer.status === 409) assertRefused(answer, 409);
      }
      const [one, two] = await Promise.all(servers.map((server) => server.list()));
      assert.deepEqual(one, two);
      const taken = assertSoundHotel(one, today);
      const free = await freeNights(servers[0], dayOf(0), dayOf(140));
      assert.deepEqual(free, nightsOf({ checkIn: dayOf(0), checkOut: dayOf(140) }).filter((night) => !taken.has(night)));
      const created = answers.filter((answer) => answer.status === 201).map((answer) => answer.body.id);
      assert.equal(new Set(created).size, created.length);
      for (const id of created) assert.ok(one.some((booking) => booking.id === id));
    });

    it("ends holds on time while the servers are busy, and hands the nights to the waiting guests", async () => {
      const holds = await Promise.all(Array.from({ length: 30 }, async (_, place) => {
        const stay = [dayOf(200 + place), dayOf(201 + place)];
        const { body: held } = await either().book("Holder", ...stay, { hold: true });
        const { body: waiting } = await either().book("Waiter", ...stay, { waitlist: true });
        assert.equal(waiting.status, "waiting");
        return { stay, held, waiting, end: Date.parse(held.holdExpiresAt) };
      }));
      const lastEnd = Math.max(...holds.map((hold) => hold.end));
      let seenBefore = 0;
      let seenAfter = 0;
      const guests = Array.from({ length: 40 }, async (_, guest) => {
        while (Date.now() < lastEnd || seenAfter < 200) {
          const { stay, held, waiting, end } = holds[Math.floor(Math.random() * holds.length)];
          const asked = Date.now();
          const kind = guest % 4;
          if (kind === 0) {
            assertRefused(await either().book("Pusher", ...stay), 409);
          } else {
            const { body } = await either().request("GET", kind === 1 ? "/bookings" : `/bookings/${kind === 2 ? held.id : waiting.id}`);
            const answered = Date.now();
            const statusOf = (id) => (kind === 1 ? body.bookings.find((booking) => booking.id === id) : body).status;
            if (asked >= end) {
              seenAfter++;
              if (kind !== 3) assert.equal(statusOf(held.id), "expired", `asked ${asked - end} ms after the end`);
              if (kind !== 2) assert.equal(statusOf(waiting.id), "confirmed", `asked ${asked - end} ms after the end`);
            } else if (answered < end) {
              seenBefore++;
              if (kind !== 3) assert.equal(statusOf(held.id), "held", `answered ${end - answered} ms before the end`);
              if (kind !== 2) assert.equal(statusOf(waiting.id), "waiting");
            }
          }
        }
      });
      await Promise.all(guests);
      assert.ok(seenBefore > 20, `only ${seenBefore} looks before the end`);
      for (const { held } of holds) assertRefused(await either().request("POST", `/bookings/${held.id}/confirm`), 409);
    });
  });

  it("forgets nothing it has answered, and does nothing by halves, when it is killed in a storm of changes", async () => {
    let server = await RealServer.start({ dataDir: "storm" });
    const start = addDays(new Date().toISOString().slice(0, 10), 60);
    let nextDay = 0;
    /** By id, all states a booking may be in: the last one answered, and those a request without an answer may have caused. */
    const possible = new Map();

    /** Books and changes without a break. As soon as there are enough bookings, the plug is pulled, whatever the others are doing. */
    const guestInTheStorm = async (name, enough) => {
      for (;;) {
        if (possible.size >= enough) server.kill();
        const checkIn = addDays(start, (nextDay += 4));
        const { body: booked } = await server.book(name, checkIn, addDays(checkIn, 2));
        possible.set(booked.id, [booked]);
        const { body: waiting } = await server.book(`Behind ${name}`, checkIn, addDays(checkIn, 1), { waitlist: true });
        assert.deepEqual([booked.status, waiting.status], ["confirmed", "waiting"]);
        const served = { ...waiting, status: "confirmed" };
        possible.set(waiting.id, [waiting, served]);

        const newStay = { checkIn: addDays(checkIn, 1), checkOut: addDays(checkIn, 3) };
        const [method, changed] = Math.random() < 0.5
          ? ["PATCH", { ...booked, ...newStay }]
          : ["DELETE", { ...booked, status: "cancelled", refundAmount: booked.totalPrice }];
        possible.set(booked.id, [booked, changed]);
        const answer = await server.request(method, `/bookings/${booked.id}`, method === "PATCH" ? newStay : undefined);
        assert.deepEqual(answer.body, changed);
        possible.set(booked.id, [changed]);
        possible.set(waiting.id, [served]);
      }
    };

    for (let round = 0; round < 3; round++) {
      const enough = possible.size + 150 + Math.floor(Math.random() * 100);
      const guests = Array.from({ length: 40 }, (_, guest) =>
        guestInTheStorm(`Storm ${guest}`, enough).catch((error) => {
          // A broken connection or half an answer. That is the point.
          if (error.name !== "TypeError" && error.name !== "SyntaxError") throw error;
        }));
      await Promise.all(guests);
      await server.kill();

      server = await RealServer.start({ dataDir: "storm" });
      const bookings = await server.list();
      const stored = new Map(bookings.map((booking) => [booking.id, booking]));
      for (const [id, states] of possible) {
        const isKnown = states.some((state) => isDeepStrictEqual(state, stored.get(id)));
        assert.ok(isKnown, `${JSON.stringify(states)} became ${JSON.stringify(stored.get(id))}`);
        possible.set(id, [stored.get(id)]);
      }
      const taken = assertSoundHotel(bookings, start);
      const free = await freeNights(server, start, addDays(start, nextDay + 4));
      assert.equal(free.length, nextDay + 4 - taken.size, "the calendar and the bookings agree");
    }
    await server.stop();
  });
});
