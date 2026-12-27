import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { BookingSystem, type Change } from "./bookingSystem.ts";
import { ChangeQueue } from "./changeQueue.ts";
import { openDatabase } from "./database.ts";
import type { Booking } from "./types.ts";

const DEFAULT_HOLD_SECONDS = 600;

/** Next bundles each route on its own, so a module variable alone would open the file once per route. */
const shared = globalThis as typeof globalThis & { mitzihornDatabase?: DatabaseSync };

let system: BookingSystem | undefined;
let queue: ChangeQueue | undefined;

/** The booking system of the running app, for reading. Opens the database at the first call, so never during a build. */
export function bookingSystem(): BookingSystem {
  shared.mitzihornDatabase ??= openDatabaseInDataDir();
  system ??= new BookingSystem({
    database: shared.mitzihornDatabase,
    now: () => Date.now(),
    holdSeconds: () => parseHoldSeconds(process.env.HOLD_SECONDS),
  });
  return system;
}

/** Does one change. It is safely on the disk when the promise resolves; a refusal rejects it. */
export function changeBookings(change: Change): Promise<Booking> {
  queue ??= new ChangeQueue(bookingSystem());
  return queue.add(change);
}

/** Accepts every finite number from 0 upwards, also fractions. Anything else means the default. */
export function parseHoldSeconds(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return DEFAULT_HOLD_SECONDS;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_HOLD_SECONDS;
}

function openDatabaseInDataDir(): DatabaseSync {
  const directory = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data");
  mkdirSync(directory, { recursive: true });
  return openDatabase(join(directory, "bookings.db"));
}
