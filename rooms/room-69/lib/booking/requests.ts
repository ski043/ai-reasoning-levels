import { dateAt, daysBetween, isCalendarDate } from "./dates.ts";
import { Refusal } from "./refusal.ts";

export type Stay = { checkIn: string; checkOut: string };
export type NewBooking = Stay & { guestName: string; hold: boolean; waitlist: boolean };

const MAX_NAME_LENGTH = 100;
const MAX_NIGHTS = 30;
const MAX_AVAILABILITY_NIGHTS = 36_600; // about 100 years

type Fields = Record<string, unknown>;

function asFields(body: unknown): Fields {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Refusal(400, "The request body must be a JSON object.");
  }
  return body as Fields;
}

function readDate(fields: Fields, name: string): string {
  const value = fields[name];
  if (value === undefined || value === null) throw new Refusal(400, `${name} is missing.`);
  if (!isCalendarDate(value)) {
    throw new Refusal(400, `${name} must be a real calendar date, written as YYYY-MM-DD.`);
  }
  return value;
}

function readFlag(fields: Fields, name: string): boolean {
  const value = fields[name];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new Refusal(400, `${name} must be true or false.`);
  return value;
}

function readGuestName(fields: Fields): string {
  const value = fields.guestName;
  if (value === undefined || value === null) throw new Refusal(400, "guestName is missing.");
  if (typeof value !== "string") throw new Refusal(400, "guestName must be text.");
  const name = value.trim();
  if (name === "") throw new Refusal(400, "Please give a guest name.");
  // Count characters the way a reader does, so an emoji is one and not two.
  if ([...name].length > MAX_NAME_LENGTH) {
    throw new Refusal(400, `The guest name can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  return name;
}

/** Checks the dates of a new or moved stay. `now` decides which day is today. */
export function readStay(body: unknown, now: number): Stay {
  const fields = asFields(body);
  const checkIn = readDate(fields, "checkIn");
  const checkOut = readDate(fields, "checkOut");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw new Refusal(400, "checkOut must be at least one day after checkIn.");
  if (nights > MAX_NIGHTS) throw new Refusal(400, `A stay can be at most ${MAX_NIGHTS} nights long.`);
  if (checkIn < dateAt(now)) throw new Refusal(400, "checkIn cannot be in the past.");
  return { checkIn, checkOut };
}

export function readNewBooking(body: unknown, now: number): NewBooking {
  const fields = asFields(body);
  const guestName = readGuestName(fields);
  const stay = readStay(fields, now);
  const hold = readFlag(fields, "hold");
  const waitlist = readFlag(fields, "waitlist");
  if (hold && waitlist) {
    throw new Refusal(400, "Choose either a hold or the waiting list, not both.");
  }
  return { guestName, ...stay, hold, waitlist };
}

export function readRange(query: URLSearchParams): { from: string; to: string } {
  const fields = { from: query.get("from"), to: query.get("to") };
  const from = readDate(fields, "from");
  const to = readDate(fields, "to");
  const nights = daysBetween(from, to);
  if (nights < 0) throw new Refusal(400, "to cannot be before from.");
  if (nights > MAX_AVAILABILITY_NIGHTS) {
    throw new Refusal(400, "Please ask for at most 100 years of nights at a time.");
  }
  return { from, to };
}
