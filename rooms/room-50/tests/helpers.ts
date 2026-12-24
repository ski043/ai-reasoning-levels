import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { BookingError, openStore } from "../lib/booking/store.ts";

export const PRICE = 100;
export const DAY = 86_400_000;
export const NOON = Date.parse("2027-03-01T12:00:00Z");

const folders: string[] = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function newFolder() {
  const folder = mkdtempSync(join(tmpdir(), "room-"));
  folders.push(folder);
  return folder;
}

/** A hotel with a clock the test can turn, and a switch to turn the app off and on again. */
export function hotel({ holdSeconds = 600, start = NOON } = {}) {
  const clock = { at: start };
  const dataDir = newFolder();
  const open = () =>
    openStore({ dataDir, pricePerNight: PRICE, holdSeconds, now: () => clock.at });
  let store = open();
  return {
    clock,
    get store() {
      return store;
    },
    restart(offFor = 0) {
      store.close();
      clock.at += offFor;
      store = open();
    },
    book(guestName: string, checkIn: string, checkOut: string, extra: object = {}) {
      return store.create({ guestName, checkIn, checkOut, ...extra });
    },
    statuses() {
      return Object.fromEntries(store.list().map((b) => [b.guestName, b.status]));
    },
  };
}

export function rejects(status: number, work: () => unknown) {
  assert.throws(work, (error) => {
    assert.ok(error instanceof BookingError, String(error));
    assert.equal(error.status, status, error.message);
    assert.ok(error.message.length > 10);
    return true;
  });
}
