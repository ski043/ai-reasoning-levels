/** Tests the built app over HTTP. Run `npm run build` first. */
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Booking, Night } from "../lib/booking/types.ts";

const root = path.join(import.meta.dirname, "..");
const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

class Hotel {
  child?: ChildProcess;
  url = "";
  readonly folder = path.join(mkdtempSync(path.join(tmpdir(), "room-51-http-")), "made", "by", "the", "app");
  readonly holdSeconds: string;
  constructor(holdSeconds: string) {
    this.holdSeconds = holdSeconds;
  }
  async start() {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, () => {
        const { port } = probe.address() as { port: number };
        probe.close(() => resolve(port));
      });
    });
    this.url = `http://127.0.0.1:${port}`;
    this.child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start"], {
      cwd: root,
      env: { ...process.env, NODE_ENV: "production", PORT: String(port), DATA_DIR: this.folder, HOLD_SECONDS: this.holdSeconds },
      stdio: "ignore",
    });
    for (let i = 0; i < 200; i++) {
      try {
        if ((await fetch(`${this.url}/api/room`)).ok) return;
      } catch {}
      await sleep(50);
    }
    throw new Error("the app did not start");
  }
  async crash() {
    const gone = new Promise((resolve) => this.child?.once("exit", resolve));
    this.child?.kill("SIGKILL");
    await gone;
  }
  async call<T = Booking & { error?: string }>(method: string, address: string, body?: unknown) {
    const response = await fetch(this.url + address, { method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    const json = (await response.json()) as T;
    if ([400, 404, 409].includes(response.status)) assert.ok(typeof (json as { error?: unknown }).error === "string" && Object.keys(json as object).length === 1, "errors have exactly one message");
    return { status: response.status, body: json };
  }
  book = (guestName: string, from: number, to: number, extra: object = {}) =>
    this.call("POST", "/api/bookings", { guestName, checkIn: day(from), checkOut: day(to), ...extra });
  bookings = async () => (await this.call<{ bookings: Booking[] }>("GET", "/api/bookings")).body.bookings;
}

function assertNoDoubleBooking(bookings: Booking[]) {
  const nights = new Map<string, string>();
  for (const b of bookings) {
    if (b.status !== "held" && b.status !== "confirmed") continue;
    for (let t = Date.parse(b.checkIn); t < Date.parse(b.checkOut); t += DAY) {
      const night = new Date(t).toISOString().slice(0, 10);
      assert.equal(nights.get(night), undefined, `two guests on ${night}`);
      nights.set(night, b.id);
    }
  }
}

describe("the API over HTTP", { concurrency: true }, () => {
  const hotel = new Hotel("600");
  before(() => hotel.start());
  after(async () => {
    await hotel.crash();
    rmSync(hotel.folder, { recursive: true, force: true });
  });

  test("creates DATA_DIR and describes the room", async () => {
    assert.ok(existsSync(hotel.folder));
    const { status, body } = await hotel.call<{ name: string; description: string; pricePerNight: number }>("GET", "/api/room");
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["description", "name", "pricePerNight"]);
    assert.ok(Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
  });

  test("the page can be shown in an iframe", async () => {
    const response = await fetch(hotel.url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-frame-options"), null);
    assert.doesNotMatch(response.headers.get("content-security-policy") ?? "", /frame-ancestors/);
  });

  test("status codes of a whole stay", async () => {
    const created = await hotel.book("  Ada Lovelace ", 100, 103, { totalPrice: 1, pricePerNight: 1, status: "held", id: "mine" });
    assert.equal(created.status, 201);
    assert.deepEqual(Object.keys(created.body).sort(), ["checkIn", "checkOut", "guestName", "holdExpiresAt", "id", "refundAmount", "status", "totalPrice"]);
    assert.deepEqual([created.body.guestName, created.body.status, created.body.totalPrice], ["Ada Lovelace", "confirmed", 15300]);
    assert.notEqual(created.body.id, "mine");
    const at = `/api/bookings/${created.body.id}`;
    assert.deepEqual((await hotel.call("GET", at)).body, created.body);
    assert.deepEqual((await hotel.call("POST", `${at}/confirm`)).body, created.body);
    assert.equal((await hotel.book("Bob", 102, 104)).status, 409);
    const waiting = await hotel.book("Bob", 102, 104, { waitlist: true });
    assert.deepEqual([waiting.status, waiting.body.status, waiting.body.totalPrice], [201, "waiting", 10200]);
    const moved = await hotel.call("PATCH", at, { checkIn: day(101), checkOut: day(105), totalPrice: 1 });
    assert.deepEqual([moved.status, moved.body.id, moved.body.totalPrice], [200, created.body.id, 20400]);
    assert.equal((await hotel.call("PATCH", at, { checkIn: day(101) })).status, 400);
    assert.equal((await hotel.call("PATCH", at, "{")).status, 400);
    const { body } = await hotel.call<{ nights: Night[] }>("GET", `/api/availability?from=${day(100)}&to=${day(106)}`);
    assert.deepEqual(body.nights.map((n) => n.available), [true, false, false, false, false, true]);
    const cancelled = await hotel.call("DELETE", at);
    assert.deepEqual([cancelled.status, cancelled.body.status, cancelled.body.refundAmount], [200, "cancelled", 20400]);
    assert.equal((await hotel.call("GET", `/api/bookings/${waiting.body.id}`)).body.status, "confirmed");
    assert.equal((await hotel.call("POST", `${at}/confirm`)).status, 409);
  });

  test("bad requests", async () => {
    for (const body of ["", "nope", "[]", "null", {}, { guestName: "A", checkIn: day(5) }, { guestName: "A", checkIn: day(-1), checkOut: day(2) }, { guestName: "A", checkIn: "2027-02-30", checkOut: "2027-03-02" }, { guestName: "A", checkIn: day(5), checkOut: day(36) }, { guestName: "A", checkIn: day(5), checkOut: day(6), hold: "yes" }])
      assert.equal((await hotel.call("POST", "/api/bookings", body)).status, 400, JSON.stringify(body));
    for (const query of ["", "?from=2027-01-01", "?from=x&to=y", "?from=2027-01-05&to=2027-01-01"]) assert.equal((await hotel.call("GET", `/api/availability${query}`)).status, 400, query);
    for (const [method, address] of [["GET", "/api/bookings/x"], ["DELETE", "/api/bookings/x"], ["POST", "/api/bookings/x/confirm"], ["GET", "/api/nothing"]]) assert.equal((await hotel.call(method, address)).status, 404, address);
    assert.equal((await hotel.call("PATCH", "/api/bookings/x", { checkIn: day(5), checkOut: day(6) })).status, 404);
  });

  test("150 guests want the same night at the same time", async () => {
    const answers = await Promise.all(Array.from({ length: 150 }, (_, i) => hotel.book(`Guest ${i}`, 200, 201, i % 3 === 0 ? { waitlist: true } : { hold: i % 3 === 1 })));
    const winners = answers.filter((a) => a.body.status === "held" || a.body.status === "confirmed");
    assert.equal(winners.length, 1);
    const queue = (await hotel.bookings()).filter((b) => b.checkIn === day(200) && b.status === "waiting");
    // Everybody cancels at once; the room must always pass to exactly one other guest.
    let current: string | undefined = winners[0].body.id;
    for (const next of queue.slice(0, 5)) {
      await Promise.all([hotel.call("DELETE", `/api/bookings/${current}`), ...Array.from({ length: 10 }, () => hotel.book("Pushy", 200, 201).then((a) => assert.equal(a.status, 409)))]);
      current = (await hotel.bookings()).find((b) => b.checkIn === day(200) && b.status === "confirmed")?.id;
      assert.equal(current, next.id, "the oldest waiting guest is next");
    }
    assertNoDoubleBooking(await hotel.bookings());
  });

  test("a busy evening never double-books", async () => {
    const mine: string[] = [];
    await Promise.all(
      Array.from({ length: 24 }, async (_, guest) => {
        for (let i = 0; i < 12; i++) {
          const from = 300 + ((guest * 7 + i * 5) % 20);
          const made = await hotel.book(`G${guest}`, from, from + 1 + (i % 4), [{}, { hold: true }, { waitlist: true }][i % 3]);
          if (made.status === 201) mine.push(made.body.id);
          const some = mine[(guest * 31 + i * 17) % Math.max(1, mine.length)];
          if (!some) continue;
          if (i % 4 === 0) await hotel.call("DELETE", `/api/bookings/${some}`);
          else if (i % 4 === 1) await hotel.call("PATCH", `/api/bookings/${some}`, { checkIn: day(from + 1), checkOut: day(from + 3) });
          else if (i % 4 === 2) await hotel.call("POST", `/api/bookings/${some}/confirm`);
        }
      }),
    );
    const all = await hotel.bookings();
    assertNoDoubleBooking(all);
    for (const id of mine) assert.ok(all.some((b) => b.id === id), "no booking is lost");
  });
});

describe("crashes and restarts", () => {
  const hotel = new Hotel("2");
  after(async () => {
    await hotel.crash();
    rmSync(hotel.folder, { recursive: true, force: true });
  });
  test("everything survives kill -9, and holds run out while the app is down", async () => {
    await hotel.start();
    const answers = await Promise.all(Array.from({ length: 30 }, (_, i) => hotel.book(`Guest ${i}`, 10 + i, 11 + i)));
    assert.ok(answers.every((a) => a.status === 201));
    const held = (await hotel.book("Holder", 50, 51, { hold: true })).body;
    const waiting = (await hotel.book("Waiter", 50, 51, { waitlist: true })).body;
    assert.deepEqual([held.status, waiting.status], ["held", "waiting"]);
    const before = await hotel.bookings();
    await hotel.crash();
    await hotel.start();
    if (Date.now() < Date.parse(held.holdExpiresAt as string) - 200) assert.deepEqual(await hotel.bookings(), before);
    await hotel.crash();
    await sleep(Math.max(0, Date.parse(held.holdExpiresAt as string) - Date.now()) + 50);
    await hotel.start();
    assert.equal((await hotel.book("Pushy", 50, 51)).status, 409);
    const after = await hotel.bookings();
    assert.deepEqual(after.slice(0, 30), before.slice(0, 30));
    assert.deepEqual([after[30].status, after[30].holdExpiresAt, after[31].status], ["expired", null, "confirmed"]);
  });
});
