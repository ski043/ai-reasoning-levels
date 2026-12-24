import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { inDays, sleep, startApp } from "./server.ts";

let app: Awaited<ReturnType<typeof startApp>>;
before(async () => {
  app = await startApp({ HOLD_SECONDS: "3" });
});
after(() => app.stop());

test("creates its data folder and starts empty", async () => {
  assert.ok(existsSync(app.dataDir));
  assert.deepEqual(await app.list(), []);
});

test("a hold frees its nights at the moment it says, for the waiting guest", async () => {
  const [checkIn, checkOut] = [inDays(10), inDays(12)];
  const hold = (await app.book("Holder", checkIn, checkOut, { hold: true })).body;
  const waiting = (await app.book("Patient", checkIn, checkOut, { waitlist: true })).body;
  assert.equal(waiting.status, "waiting");
  const ends = Date.parse(hold.holdExpiresAt);

  // Ask again and again across the deadline. No answer may be early or late.
  let after = 0;
  while (after < 5) {
    const sent = Date.now();
    const [seen, other, pusher] = await Promise.all([
      app.call("GET", `/api/bookings/${hold.id}`),
      app.call("GET", `/api/bookings/${waiting.id}`),
      app.book("Pusher", checkIn, checkOut),
    ]);
    const received = Date.now();
    assert.equal(pusher.status, 409);
    if (received < ends) assert.deepEqual([seen.body.status, other.body.status], ["held", "waiting"]);
    if (sent >= ends) {
      assert.deepEqual([seen.body.status, seen.body.holdExpiresAt, other.body.status], ["expired", null, "confirmed"]);
      after++;
    }
    await sleep(20);
  }
  assert.equal((await app.call("POST", `/api/bookings/${hold.id}/confirm`)).status, 409);
  assert.equal((await app.call("DELETE", `/api/bookings/${hold.id}`)).status, 409);
});

test("nothing is lost when the plug is pulled, and time goes on meanwhile", async () => {
  const day = (n: number) => inDays(30 + n);
  const made = await Promise.all(Array.from({ length: 25 }, (_, i) => app.book(`Keep ${i}`, inDays(100 + i), inDays(101 + i))));
  const early = (await app.book("Early", day(0), day(1), { hold: true })).body;
  await sleep(300);
  const late = (await app.book("Late", day(1), day(2), { hold: true })).body;
  const both = (await app.book("Both", day(0), day(2), { waitlist: true })).body;
  const one = (await app.book("One", day(0), day(1), { waitlist: true })).body;
  const before = await app.list();
  await app.kill();
  assert.ok(made.every((m) => m.status === 201));

  await app.start();
  const back = await app.list();
  assert.deepEqual(back.map((b: any) => b.id), before.map((b: any) => b.id));
  if (Date.now() < Date.parse(early.holdExpiresAt)) assert.deepEqual(back, before);
  await app.kill();

  await sleep(Math.max(0, Date.parse(late.holdExpiresAt) - Date.now() + 100));
  await app.start();
  const status = Object.fromEntries((await app.list()).map((b: any) => [b.id, b.status]));
  assert.deepEqual([early, late, both, one].map((b) => status[b.id]), ["expired", "expired", "waiting", "confirmed"]);
  assert.equal((await app.list()).filter((b: any) => b.guestName.startsWith("Keep") && b.status === "confirmed").length, 25);
});
