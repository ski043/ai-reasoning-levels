// What is on the disk: bookings outlive the app, and several processes can share one folder.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { openDatabase } from "../../lib/booking/database.ts";
import { checkHotel } from "./support/invariants.ts";
import { DAY, TestHotel } from "./support/testHotel.ts";

const folder = mkdtempSync(join(tmpdir(), "mitzihorn-storage-"));
after(() => rmSync(folder, { recursive: true }));

test("bookings are still there after a restart, and holds go on running while the app is off", () => {
  const file = join(folder, "restart.db");
  const before = new TestHotel("2027-03-01T12:00:00.000Z", file);
  before.hold("Ada", "2027-03-01", "2027-03-04", 600);
  before.hold("Bob", "2027-03-04", "2027-03-06", 20 * 3600);
  before.wait("Cy", "2027-03-01", "2027-03-03");
  before.wait("Dee", "2027-03-02", "2027-03-05");
  const bookings = before.bookings.list();
  before.database.close();

  const soonAfter = new TestHotel("2027-03-01T12:09:59.999Z", file);
  assert.deepEqual(soonAfter.bookings.list(), bookings);
  soonAfter.database.close();

  const daysLater = new TestHotel("2027-03-09T00:00:00.000Z", file);
  assert.equal(daysLater.summary(), "Ada: expired, Bob: expired, Cy: confirmed, Dee: waiting");
  checkHotel(daysLater);
  daysLater.database.close();
});

test("a database of a newer app is not touched", () => {
  const file = join(folder, "newer.db");
  const database = openDatabase(file);
  database.exec("PRAGMA user_version = 99");
  database.close();
  assert.throws(() => openDatabase(file), /version 99/);
});

test("the tables themselves refuse to give a night to two guests", () => {
  const hotel = new TestHotel();
  hotel.book("Ada", "2027-03-01", "2027-03-02");
  hotel.book("Bob", "2027-03-02", "2027-03-03");
  assert.throws(() => hotel.database.exec("UPDATE nights SET night = '2027-03-01'"), /UNIQUE/);
});

test("a failure in the middle of a request changes nothing", () => {
  const hotel = new TestHotel();
  const booking = hotel.book("Ada", "2027-03-01", "2027-03-04");
  hotel.wait("Bob", "2027-03-01", "2027-03-02");
  hotel.database.exec(`
    CREATE TRIGGER broken_disk BEFORE UPDATE ON bookings WHEN old.status = 'waiting'
    BEGIN SELECT RAISE(ABORT, 'broken disk'); END`);
  const bookings = hotel.bookings.list();
  assert.throws(() => hotel.bookings.cancel(booking.id), /broken disk/);
  assert.deepEqual(hotel.bookings.list(), bookings);
  checkHotel(hotel);
});

test("eight processes that start at once and want the same nights get them once", async () => {
  const file = join(folder, "crowd.db");
  const wins = await Promise.all(Array.from({ length: 8 }, (_, index) => runGuest(file, `Process ${index}`)));

  const hotel = new TestHotel(new Date(Date.parse("2027-03-01T12:00:00.000Z") + DAY).toISOString(), file);
  checkHotel(hotel);
  const confirmed = hotel.bookings.list().filter(({ status }) => status === "confirmed");
  assert.equal(confirmed.length, 20, "each of the 20 stays has exactly one winner");
  assert.equal(wins.reduce((sum, count) => sum + count), 20);
  hotel.database.close();
});

/** Lets another process try to book 20 different stays. Resolves to how many it got. */
function runGuest(file: string, guestName: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = fork(join(import.meta.dirname, "support/greedyGuest.ts"), [file, guestName], { silent: true });
    let errors = "";
    let wins: number | undefined;
    child.stderr!.on("data", (chunk) => (errors += chunk));
    child.on("message", (message) => (wins = message as number));
    child.on("exit", () => (wins === undefined ? reject(new Error(errors)) : resolve(wins)));
  });
}
