import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { inDays, startApp } from "./server.ts";

let app: Awaited<ReturnType<typeof startApp>>;
before(async () => {
  app = await startApp();
});
after(() => app.stop());

const assertError = (answer: { status: number; body: any }, status: number) => {
  assert.equal(answer.status, status, JSON.stringify(answer.body));
  assert.deepEqual(Object.keys(answer.body), ["error"]);
  assert.equal(typeof answer.body.error, "string");
};

test("the page fills a frame and may be embedded", async () => {
  const { status, headers, body } = await app.call("GET", "/");
  assert.equal(status, 200);
  assert.match(headers.get("content-type")!, /text\/html/);
  assert.match(body, /<html/);
  assert.equal(headers.get("x-frame-options"), null);
  assert.equal(headers.get("content-security-policy"), null);
});

test("GET /api/room", async () => {
  const { status, body } = await app.call("GET", "/api/room");
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body), ["name", "description", "pricePerNight"]);
  assert.ok(Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
});

test("a stay from booking to refund, exactly in the shape of the spec", async () => {
  const { pricePerNight } = (await app.call("GET", "/api/room")).body;
  const [checkIn, checkOut] = [inDays(40), inDays(43)];
  const made = await app.book("Ada Lovelace", checkIn, checkOut, { totalPrice: 1, pricePerNight: 1, id: "mine", status: "cancelled" });
  assert.equal(made.status, 201);
  assert.deepEqual(made.body, {
    id: made.body.id, guestName: "Ada Lovelace", checkIn, checkOut,
    totalPrice: 3 * pricePerNight, status: "confirmed", holdExpiresAt: null, refundAmount: 0,
  });
  assert.notEqual(made.body.id, "mine");
  const path = `/api/bookings/${made.body.id}`;
  assert.deepEqual((await app.call("GET", path)).body, made.body);

  const moved = await app.call("PATCH", path, { checkIn: inDays(41), checkOut: inDays(45), totalPrice: 1 });
  assert.equal(moved.status, 200);
  assert.deepEqual(moved.body, { ...made.body, checkIn: inDays(41), checkOut: inDays(45), totalPrice: 4 * pricePerNight });

  const nights = (await app.call("GET", `/api/availability?from=${inDays(40)}&to=${inDays(46)}`)).body.nights;
  assert.deepEqual(nights, [40, 41, 42, 43, 44, 45].map((d) => ({ date: inDays(d), available: d < 41 || d > 44 })));

  assert.deepEqual((await app.call("POST", `${path}/confirm`)).body, moved.body);
  const cancelled = await app.call("DELETE", path);
  assert.equal(cancelled.status, 200);
  assert.deepEqual(cancelled.body, { ...moved.body, status: "cancelled", refundAmount: 4 * pricePerNight });
  assert.deepEqual(await app.call("DELETE", path).then((a) => [a.status, a.body]), [200, cancelled.body]);
  assertError(await app.call("POST", `${path}/confirm`), 409);
  assertError(await app.call("PATCH", path, { checkIn, checkOut }), 409);
});

test("a hold lasts 600 seconds unless told otherwise", async () => {
  const sent = Date.now();
  const { status, body } = await app.book("Holder", inDays(60), inDays(61), { hold: true });
  assert.equal(status, 201);
  assert.equal(body.status, "held");
  assert.match(body.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  const lasts = Date.parse(body.holdExpiresAt) - sent;
  assert.ok(lasts >= 600_000 && lasts < 602_000, `${lasts}`);
  const confirmed = await app.call("POST", `/api/bookings/${body.id}/confirm`);
  assert.deepEqual([confirmed.status, confirmed.body], [200, { ...body, status: "confirmed", holdExpiresAt: null }]);
});

test("every kind of mistake gets a clear error", async () => {
  const before = (await app.list()).length;
  const ok = { guestName: "Ada", checkIn: inDays(70), checkOut: inDays(71) };
  for (const body of ["", "{", "null", "[]", '"x"', "{}", { ...ok, guestName: " " }, { ...ok, guestName: "x".repeat(101) },
    { ...ok, checkIn: inDays(-1) }, { ...ok, checkOut: ok.checkIn }, { ...ok, checkOut: inDays(101) }, { ...ok, checkOut: "2027-02-30" },
    { ...ok, hold: true, waitlist: true }, { ...ok, hold: "yes" }, "x".repeat(200_000)]) {
    assertError(await app.call("POST", "/api/bookings", body), 400);
  }
  for (const query of ["", "?from=2027-03-01", "?from=2027-03-05&to=2027-03-01", "?from=2027-02-30&to=2027-03-02", "?from=a&to=b"]) {
    assertError(await app.call("GET", `/api/availability${query}`), 400);
  }
  assertError(await app.call("GET", "/api/bookings/nobody"), 404);
  assertError(await app.call("DELETE", "/api/bookings/nobody"), 404);
  assertError(await app.call("POST", "/api/bookings/nobody/confirm"), 404);
  assertError(await app.call("PATCH", "/api/bookings/nobody", { checkIn: ok.checkIn, checkOut: ok.checkOut }), 404);
  assertError(await app.call("GET", "/api/nothing/here"), 404);
  assert.equal((await app.list()).length, before);
});

test("150 guests at once: one gets the night, nobody else does", async () => {
  const [checkIn, checkOut] = [inDays(100), inDays(102)];
  const answers = await Promise.all(Array.from({ length: 150 }, (_, i) => app.book(`Racer ${i}`, checkIn, checkOut, i % 3 ? {} : { hold: true })));
  assert.equal(answers.filter((a) => a.status === 201).length, 1);
  for (const a of answers) if (a.status !== 201) assertError(a, 409);
});

test("a crowd of overlapping stays never shares a night", async () => {
  const answers = await Promise.all(Array.from({ length: 200 }, (_, i) => app.book(`Crowd ${i}`, inDays(120 + (i * 7) % 40), inDays(121 + ((i * 7) % 40) + (i % 5)))));
  const nights = new Set<string>();
  for (const { status, body } of answers) {
    if (status !== 201) continue;
    for (let t = Date.parse(body.checkIn); t < Date.parse(body.checkOut); t += 86_400_000) {
      assert.ok(!nights.has(String(t)), "double booking");
      nights.add(String(t));
    }
  }
  assert.ok(nights.size > 20);
});

test("two guests swapping dates at once cannot both land on the same night", async () => {
  const a = (await app.book("Swap A", inDays(200), inDays(201))).body;
  const b = (await app.book("Swap B", inDays(202), inDays(203))).body;
  const answers = await Promise.all([a, b, a, b, a, b].map(({ id }) => app.call("PATCH", `/api/bookings/${id}`, { checkIn: inDays(201), checkOut: inDays(202) })));
  assert.deepEqual(answers.map((x) => x.status).sort(), [200, 200, 200, 409, 409, 409]);
});

test("the waiting list is served in order while new guests push in", async () => {
  const [checkIn, checkOut] = [inDays(210), inDays(212)];
  const first = (await app.book("Sleeper", checkIn, checkOut)).body;
  const waiting = [];
  for (let i = 0; i < 5; i++) waiting.push((await app.book(`Waiting ${i}`, checkIn, checkOut, { waitlist: true })).body);
  assert.ok(waiting.every((w) => w.status === "waiting"));

  let current = first;
  for (const next of waiting) {
    const pushers = Array.from({ length: 20 }, (_, i) => app.book(`Pusher ${i}`, checkIn, checkOut));
    const [cancelled] = await Promise.all([app.call("DELETE", `/api/bookings/${current.id}`), ...pushers]);
    assert.equal(cancelled.status, 200);
    assert.ok((await Promise.all(pushers)).every((p) => p.status === 409));
    current = (await app.call("GET", `/api/bookings/${next.id}`)).body;
    assert.equal(current.status, "confirmed", current.guestName);
  }
});
