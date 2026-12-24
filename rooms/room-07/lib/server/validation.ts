import { formatDate, parseDate } from "../shared/dates.ts";
import { MAX_NAME_LENGTH, MAX_NIGHTS } from "../shared/room.ts";
import { invalid } from "./errors.ts";

/** A stay as day numbers: `checkIn` is the first night, `checkOut` the first morning after. */
export type Stay = { checkIn: number; checkOut: number };

export type NewBooking = Stay & { guestName: string; hold: boolean; waitlist: boolean };

/** Generous, but it stops one request from asking for millions of nights. */
const MAX_AVAILABILITY_NIGHTS = 36_600;

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("The request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function readDate(value: unknown, field: string): number {
  if (value === undefined || value === null || value === "") {
    throw invalid(`Please give a ${field} date.`);
  }
  const day = parseDate(value);
  if (day === null) {
    throw invalid(`${field} must be a real calendar date written as YYYY-MM-DD.`);
  }
  return day;
}

function readFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw invalid(`${field} must be true or false.`);
  return value;
}

function readStay(body: Record<string, unknown>, today: number): Stay {
  const checkIn = readDate(body.checkIn, "checkIn");
  const checkOut = readDate(body.checkOut, "checkOut");
  if (checkIn < today) {
    throw invalid(`checkIn cannot be in the past. Today is ${formatDate(today)} (UTC).`);
  }
  if (checkOut <= checkIn) {
    throw invalid("checkOut must be at least one night after checkIn.");
  }
  if (checkOut - checkIn > MAX_NIGHTS) {
    throw invalid(`A stay can be at most ${MAX_NIGHTS} nights.`);
  }
  return { checkIn, checkOut };
}

export function parseNewBooking(input: unknown, today: number): NewBooking {
  const body = asObject(input);

  if (typeof body.guestName !== "string") throw invalid("Please give a guestName.");
  const guestName = body.guestName.trim();
  // Counted in characters, not UTF-16 units, so an emoji or a rare Han character is one.
  const length = [...guestName].length;
  if (length === 0) throw invalid("Please give a guestName.");
  if (length > MAX_NAME_LENGTH) {
    throw invalid(`guestName can be at most ${MAX_NAME_LENGTH} characters.`);
  }

  const hold = readFlag(body.hold, "hold");
  const waitlist = readFlag(body.waitlist, "waitlist");
  if (hold && waitlist) {
    throw invalid("A booking can use hold or waitlist, but not both.");
  }

  return { guestName, ...readStay(body, today), hold, waitlist };
}

export function parseMove(input: unknown, today: number): Stay {
  return readStay(asObject(input), today);
}

export function parseRange(params: URLSearchParams): { from: number; to: number } {
  const from = readDate(params.get("from"), "from");
  const to = readDate(params.get("to"), "to");
  if (to < from) throw invalid("to must not be before from.");
  if (to - from > MAX_AVAILABILITY_NIGHTS) {
    throw invalid(`Please ask for at most ${MAX_AVAILABILITY_NIGHTS} nights at a time.`);
  }
  return { from, to };
}
