import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { type Booking, dayOf, isoDate, MAX_NIGHTS, refund, ROOM } from "./stays";

export class GuestError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

type Input = Record<string, unknown>;
type Row = {
  id: string;
  guestName: string;
  arrival: number;
  departure: number;
  status: Booking["status"];
  expires: number | null;
  refundAmount: number;
};

function parseDate(value: unknown, field: string) {
  const invalid = () => new GuestError(400, `Use a real date in YYYY-MM-DD format for ${field}.`);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid();
  const instant = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(instant) || isoDate(dayOf(instant)) !== value) throw invalid();
  return dayOf(instant);
}

function stayDates(data: Input, today: number) {
  const arrival = parseDate(data.checkIn, "check-in");
  const departure = parseDate(data.checkOut, "check-out");
  if (arrival < today) throw new GuestError(400, "Check-in must be today or later (UTC).");
  if (departure <= arrival || departure - arrival > MAX_NIGHTS) {
    throw new GuestError(400, `Choose a stay of 1 to ${MAX_NIGHTS} nights.`);
  }
  return { arrival, departure };
}

function booking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guestName,
    checkIn: isoDate(row.arrival),
    checkOut: isoDate(row.departure),
    totalPrice: (row.departure - row.arrival) * ROOM.pricePerNight,
    status: row.status,
    holdExpiresAt: row.expires === null ? null : new Date(row.expires).toISOString(),
    refundAmount: row.refundAmount,
  };
}

function holdDuration() {
  const seconds = Number(process.env.HOLD_SECONDS?.trim() || "600");
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : 600_000;
}

async function openStore() {
  const dir = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, "northstar.sqlite");
  // Two cold processes can both obtain a read lock before changing the journal
  // mode. SQLite can return SQLITE_BUSY immediately on that lock upgrade,
  // bypassing busy_timeout. Drop the lock and reopen before trying again.
  const deadline = performance.now() + 15_000;
  for (let backoff = 4; ; backoff = Math.min(125, backoff * 2)) {
    const db = new DatabaseSync(file);
    try {
      return initialize(db);
    } catch (error) {
      db.close();
      const busy = error instanceof Error && "errcode" in error && error.errcode === 5;
      if (!busy || performance.now() >= deadline) throw error;
      await delay(backoff);
    }
  }
}

function initialize(db: DatabaseSync) {
  db.exec(`
    PRAGMA busy_timeout = 15000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      guestName TEXT NOT NULL,
      arrival INTEGER NOT NULL,
      departure INTEGER NOT NULL CHECK (departure > arrival AND departure <= arrival + 30),
      status TEXT NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      expires INTEGER,
      refundAmount INTEGER NOT NULL DEFAULT 0,
      CHECK ((status = 'held') = (expires IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS holds ON bookings(expires) WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS waiting ON bookings(seq) WHERE status = 'waiting';
    CREATE TABLE IF NOT EXISTS occupancy (
      night INTEGER PRIMARY KEY,
      id TEXT NOT NULL REFERENCES bookings(id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS stay ON occupancy(id);
    COMMIT;
  `);

  const byId = db.prepare("SELECT * FROM bookings WHERE id = ?");
  const all = db.prepare("SELECT * FROM bookings ORDER BY seq");
  const insert = db.prepare(
    "INSERT INTO bookings (id,guestName,arrival,departure,status,expires) VALUES (?,?,?,?,?,?)",
  );
  const take = db.prepare("INSERT INTO occupancy (night,id) VALUES (?,?)");
  const release = db.prepare("DELETE FROM occupancy WHERE id = ?");
  const occupied = db.prepare("SELECT night FROM occupancy WHERE night >= ? AND night < ?");
  const conflict = db.prepare("SELECT 1 FROM occupancy WHERE night >= ? AND night < ? AND id <> ? LIMIT 1");
  const move = db.prepare("UPDATE bookings SET arrival = ?, departure = ? WHERE id = ?");
  const confirm = db.prepare("UPDATE bookings SET status = 'confirmed', expires = NULL WHERE id = ?");
  const cancel = db.prepare(
    "UPDATE bookings SET status = 'cancelled', expires = NULL, refundAmount = ? WHERE id = ?",
  );
  const due = db.prepare(
    "SELECT DISTINCT expires FROM bookings WHERE status = 'held' AND expires <= ? ORDER BY expires",
  );
  const expire = db.prepare(
    "UPDATE bookings SET status = 'expired', expires = NULL WHERE status = 'held' AND expires = ? RETURNING id",
  );
  const queue = db.prepare(
    "SELECT id, arrival, departure FROM bookings WHERE status = 'waiting' AND arrival >= ? ORDER BY seq",
  );

  function find(id: string) {
    const row = byId.get(id) as Row | undefined;
    if (!row) throw new GuestError(404, "We couldn't find a stay with that reference.");
    return row;
  }

  function reserve(id: string, arrival: number, departure: number) {
    for (let night = arrival; night < departure; ++night) take.run(night, id);
  }

  function promote(today: number) {
    for (const { id, arrival, departure } of queue.all(today) as Row[]) {
      if (conflict.get(arrival, departure, "")) continue;
      confirm.run(id);
      reserve(id, arrival, departure);
    }
  }

  // Replay distinct instants in time order. Releasing all overdue holds in a
  // single batch could let a long stay jump ahead of a shorter eligible one.
  function expireHolds(now: number) {
    const events = due.all(now) as { expires: number }[];
    for (const { expires } of events) {
      for (const { id } of expire.all(expires)) release.run(id);
      promote(dayOf(expires));
    }
    return events.length > 0;
  }

  return {
    transaction<T>(operation: (now: number) => T): T {
      db.exec("BEGIN IMMEDIATE");
      let replayed = false;
      try {
        const now = Date.now();
        if (expireHolds(now)) {
          // Even if this guest loses a race or sends an invalid request, the
          // preceding expirations and wait-list promotions are final.
          db.exec("SAVEPOINT guest_request");
          replayed = true;
        }
        const result = operation(now);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        if (replayed && error instanceof GuestError) db.exec("ROLLBACK TO guest_request; COMMIT");
        else db.exec("ROLLBACK");
        throw error;
      }
    },
    availability(search: URLSearchParams) {
      const start = parseDate(search.get("from"), "the start of the search");
      const end = parseDate(search.get("to"), "the end of the search");
      if (start >= end) throw new GuestError(400, "The end of the search must be after the start.");
      const taken = new Set(occupied.all(start, end).map((row) => row.night));
      return { start, end, taken };
    },
    list: () => ({ bookings: (all.all() as Row[]).map(booking) }),
    get: (id: string) => booking(find(id)),
    create(data: Input, now: number) {
      const { guestName, hold = false, waitlist = false } = data;
      const name = typeof guestName === "string" ? guestName.trim() : "";
      if (!name || name.length > 200 || Array.from(name).length > 100) {
        throw new GuestError(400, "Enter a guest name between 1 and 100 characters.");
      }
      if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
        throw new GuestError(400, "Use true or false for hold and waitlist.");
      }
      if (hold && waitlist) throw new GuestError(400, "Choose either a hold or the waiting list.");
      const { arrival, departure } = stayDates(data, dayOf(now));
      const taken = conflict.get(arrival, departure, "");
      if (taken && !waitlist)
        throw new GuestError(
          409,
          "One or more nights are taken. Try other dates or join the waiting list.",
        );
      const id = randomUUID();
      const status = taken ? "waiting" : hold ? "held" : "confirmed";
      const expires = hold ? now + holdDuration() : null;
      insert.run(id, name, arrival, departure, status, expires);
      if (!taken) reserve(id, arrival, departure);
      if (expires === now) expireHolds(now);
      return booking(find(id));
    },
    confirm(id: string) {
      const row = find(id);
      if (row.status === "confirmed") return booking(row);
      if (row.status !== "held") throw new GuestError(409, "Only an active hold can be confirmed.");
      confirm.run(id);
      return booking(find(id));
    },
    move(id: string, data: Input, now: number) {
      const row = find(id);
      const { arrival, departure } = stayDates(data, dayOf(now));
      if (row.status !== "confirmed") throw new GuestError(409, "Only a confirmed stay can change dates.");
      if (conflict.get(arrival, departure, id))
        throw new GuestError(409, "Those nights are taken. Your original stay is unchanged.");
      release.run(id);
      move.run(arrival, departure, id);
      reserve(id, arrival, departure);
      promote(dayOf(now));
      return booking(find(id));
    },
    cancel(id: string, now: number) {
      const row = find(id);
      if (row.status === "cancelled") return booking(row);
      if (row.status === "expired") throw new GuestError(409, "This hold has already expired.");
      const amount =
        row.status === "confirmed" ? refund(booking(row).totalPrice, row.arrival - dayOf(now)) : 0;
      cancel.run(amount, id);
      release.run(id);
      if (row.status !== "waiting") promote(dayOf(now));
      return booking(find(id));
    },
  };
}

let connection: ReturnType<typeof openStore> | undefined;

export async function withStore<T>(operation: (store: ReturnType<typeof initialize>, now: number) => T) {
  // Share initialization across requests. After opening the connection, run
  // each transaction synchronously from BEGIN through COMMIT.
  const store = await (connection ??= openStore().catch((error) => {
    connection = undefined;
    throw error;
  }));
  return store.transaction((now) => operation(store, now));
}
