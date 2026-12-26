import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Booking, room, daysBetween, isoDate, DAY, refund } from "./hotel";

let connection: DatabaseSync | undefined;

function openDatabase() {
  if (connection) return connection;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "blue-hour.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 15000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS stays (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL,
      totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL,
      holdExpiresAt TEXT,
      refundAmount INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS holds ON stays(holdExpiresAt) WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS queue ON stays(sequence) WHERE status = 'waiting';
    CREATE INDEX IF NOT EXISTS occupied ON stays(checkOut,checkIn) WHERE status IN ('confirmed','held');
  `);
  connection = db;
  return db;
}

const columns = "id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt, refundAmount";
const error = (status: number, message: string) => ({ status, body: { error: message } });
const ok = (body: unknown, status = 200) => ({ status, body });
const invalidDates = error(400, "Choose real dates in YYYY-MM-DD format.");
const missing = error(404, "We couldn't find that reservation.");
const taken = error(409, "Some of those nights are taken. Choose other dates or join the waiting list.");

function validDate(date: unknown): date is string {
  return (
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !date.startsWith("0000") &&
    Number.isFinite(Date.parse(date)) &&
    isoDate(Date.parse(date)) === date
  );
}

type Input = Record<string, unknown>;
function readStay({ checkIn, checkOut }: Input, today: string) {
  if (!validDate(checkIn) || !validDate(checkOut)) return invalidDates;
  if (checkIn < today) return error(400, "Check-in must be today or later (UTC).");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1 || nights > 30) return error(400, "Choose a stay of 1 to 30 nights.");
  return { checkIn, checkOut, totalPrice: nights * room.pricePerNight };
}

// Every operation runs inside the same write lock, including expiry and queue handling.
class Desk {
  private db: DatabaseSync;
  private today: string;
  private now: number;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.now = Date.now();
    this.today = isoDate(this.now);
  }

  private find(id: string) {
    return this.db.prepare(`SELECT ${columns} FROM stays WHERE id = ?`).get(id) as Booking | undefined;
  }

  private available(start: string, end: string, except = "") {
    return !this.db
      .prepare(
        `SELECT 1 FROM stays WHERE status IN ('confirmed','held')
      AND checkOut > ? AND checkIn < ? AND id != ? LIMIT 1`,
      )
      .get(start, end, except);
  }

  private promote() {
    const waiting = this.db
      .prepare(
        `SELECT id, checkIn, checkOut FROM stays
      WHERE status = 'waiting' AND checkIn >= ? ORDER BY sequence`,
      )
      .all(this.today);
    if (!waiting.length) return;
    const update = this.db.prepare("UPDATE stays SET status = 'confirmed' WHERE id = ?");
    const occupied = this.db.prepare(`SELECT 1 FROM stays WHERE status IN ('confirmed','held')
      AND checkOut > ? AND checkIn < ? LIMIT 1`);
    for (const row of waiting) {
      if (!occupied.get(row.checkIn, row.checkOut)) update.run(row.id);
    }
  }

  expire() {
    // Replay distinct deadlines separately. A later expiry must not let an older
    // request jump ahead of a stay that already fit at an earlier deadline.
    const times = this.db
      .prepare(
        `SELECT DISTINCT holdExpiresAt FROM stays
      WHERE status = 'held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt`,
      )
      .all(new Date(this.now).toISOString());
    for (const time of times) {
      this.db
        .prepare(
          `UPDATE stays SET status = 'expired', holdExpiresAt = NULL
        WHERE status = 'held' AND holdExpiresAt = ?`,
        )
        .run(time.holdExpiresAt);
      this.promote();
    }
  }

  availability(query: URLSearchParams) {
    const from = query.get("from"),
      to = query.get("to");
    if (
      !validDate(from) ||
      !validDate(to) ||
      query.getAll("from").length !== 1 ||
      query.getAll("to").length !== 1
    )
      return invalidDates;
    if (to <= from) return error(400, "The end date must be after the start date.");
    const stays = this.db
      .prepare(
        `SELECT checkIn, checkOut FROM stays WHERE status IN ('confirmed','held')
      AND checkOut > ? AND checkIn < ? ORDER BY checkIn`,
      )
      .all(from, to);
    // Only the occupied intervals need a database snapshot. Expand them into
    // nights after the commit, in bounded chunks even for very large calendars.
    let i = 0,
      t = Date.parse(from);
    const end = Date.parse(to),
      encoder = new TextEncoder();
    return ok(
      new ReadableStream<Uint8Array>({
        start(output) {
          output.enqueue(encoder.encode('{"nights":['));
        },
        pull(output) {
          let chunk = "";
          for (let n = 0; n < 1024 && t < end; n++, t += DAY) {
            const date = isoDate(t);
            while (i < stays.length && date >= String(stays[i].checkOut)) i++;
            chunk += JSON.stringify({ date, available: i === stays.length || date < String(stays[i].checkIn) });
            if (t + DAY < end) chunk += ",";
          }
          if (t >= end) chunk += "]}";
          output.enqueue(encoder.encode(chunk));
          if (t >= end) output.close();
        },
      }),
    );
  }

  create(input: Input) {
    const guestName = typeof input.guestName === "string" ? input.guestName.trim() : "";
    if (!guestName || Array.from(guestName).length > 100 || guestName.includes("\0")) {
      return error(400, "Enter a guest name between 1 and 100 characters.");
    }
    const { hold = false, waitlist = false } = input;
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
      return error(400, "Both hold and waitlist must be true or false.");
    }
    if (hold && waitlist) return error(400, "Choose either a hold or the waiting list.");
    const stay = readStay(input, this.today);
    if ("body" in stay) return stay;
    const free = this.available(stay.checkIn, stay.checkOut);
    if (!free && !waitlist) return taken;
    const status = !free ? "waiting" : hold ? "held" : "confirmed";
    const seconds = Number(process.env.HOLD_SECONDS || "600");
    const expires = hold ? new Date(this.now + seconds * 1000).toISOString() : null;
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO stays (id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, guestName, stay.checkIn, stay.checkOut, stay.totalPrice, status, expires);
    if (hold && seconds <= 0) this.expire();
    return ok(this.find(id), 201);
  }

  handle(method: string, path: string[], query: URLSearchParams, input: Input) {
    const [resource, id, action] = path;
    if (path.length === 1 && method === "GET") {
      if (resource === "room") return ok(room);
      if (resource === "availability") return this.availability(query);
      if (resource === "bookings") {
        return ok({ bookings: this.db.prepare(`SELECT ${columns} FROM stays ORDER BY sequence`).all() });
      }
    }
    if (resource !== "bookings" || path.length > 3) return error(404, "Unknown hotel service.");
    if (!id) return method === "POST" ? this.create(input) : missing;
    const existing = this.find(id);
    if (!existing) return missing;
    const { status } = existing;
    if (action) {
      if (action !== "confirm" || method !== "POST") return missing;
      if (status === "confirmed") return ok(existing);
      if (status !== "held") return error(409, "Only an active hold can be confirmed.");
      this.db.prepare("UPDATE stays SET status = 'confirmed', holdExpiresAt = NULL WHERE id = ?").run(id);
    } else if (method === "GET") {
      return ok(existing);
    } else if (method === "PATCH") {
      const stay = readStay(input, this.today);
      if ("body" in stay) return stay;
      if (status !== "confirmed") return error(409, "Only a confirmed reservation can be moved.");
      if (!this.available(stay.checkIn, stay.checkOut, id)) return taken;
      this.db
        .prepare("UPDATE stays SET checkIn = ?, checkOut = ?, totalPrice = ? WHERE id = ?")
        .run(stay.checkIn, stay.checkOut, stay.totalPrice, id);
      this.promote();
    } else if (method === "DELETE") {
      if (status === "cancelled") return ok(existing);
      if (status === "expired") return error(409, "This hold has already expired.");
      this.db
        .prepare("UPDATE stays SET status = 'cancelled', holdExpiresAt = NULL, refundAmount = ? WHERE id = ?")
        .run(refund(existing, this.today), id);
      if (status !== "waiting") this.promote();
    } else {
      return missing;
    }
    return ok(this.find(id));
  }
}

export function transact(method: string, path: string[], query: URLSearchParams, input: Input) {
  const db = openDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    const desk = new Desk(db);
    desk.expire();
    const result = desk.handle(method, path, query, input);
    db.exec("COMMIT");
    return result;
  } catch (cause) {
    db.exec("ROLLBACK");
    throw cause;
  }
}
