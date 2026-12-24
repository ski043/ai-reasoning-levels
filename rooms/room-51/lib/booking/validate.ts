import { daysBetween, isRealDate } from "./dates.ts";
import { invalid } from "./errors.ts";
import { MAX_AVAILABILITY_NIGHTS, MAX_NAME_LENGTH, MAX_NIGHTS } from "./room.ts";

export interface StayDates {
  checkIn: string;
  checkOut: string;
}

export interface NewBooking extends StayDates {
  guestName: string;
  hold: boolean;
  waitlist: boolean;
}

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("Please send the booking details as a JSON object.");
  }
  return body as Record<string, unknown>;
}

function parseFlag(value: unknown, name: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw invalid(`"${name}" must be true or false.`);
  return value;
}

/** Checks the shape of the dates. Whether check-in is in the past depends on the clock, so that is checked later. */
export function parseStay(body: unknown): StayDates {
  const { checkIn, checkOut } = asObject(body);
  if (!isRealDate(checkIn)) throw invalid("Please give a real check-in date, written as YYYY-MM-DD.");
  if (!isRealDate(checkOut)) throw invalid("Please give a real check-out date, written as YYYY-MM-DD.");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw invalid("Check-out must be at least one night after check-in.");
  if (nights > MAX_NIGHTS) throw invalid(`A stay can be at most ${MAX_NIGHTS} nights.`);
  return { checkIn, checkOut };
}

export function parseNewBooking(body: unknown): NewBooking {
  const fields = asObject(body);
  if (typeof fields.guestName !== "string") throw invalid("Please tell us the name for the booking.");
  const guestName = fields.guestName.trim();
  if (guestName === "") throw invalid("Please tell us the name for the booking.");
  // Count characters, not UTF-16 units, so that names outside the basic plane are not cut short.
  if ([...guestName].length > MAX_NAME_LENGTH) {
    throw invalid(`The name can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  const stay = parseStay(fields);
  const hold = parseFlag(fields.hold, "hold");
  const waitlist = parseFlag(fields.waitlist, "waitlist");
  if (hold && waitlist) throw invalid("Choose either a hold or the waiting list, not both.");
  return { guestName, ...stay, hold, waitlist };
}

export function assertNotPast(checkIn: string, today: string): void {
  if (checkIn < today) throw invalid(`Check-in cannot be in the past. The earliest check-in is today, ${today}.`);
}

export function parseRange(from: string | null, to: string | null): { from: string; to: string } {
  if (!isRealDate(from)) throw invalid('Please give a real "from" date, written as YYYY-MM-DD.');
  if (!isRealDate(to)) throw invalid('Please give a real "to" date, written as YYYY-MM-DD.');
  const nights = daysBetween(from, to);
  if (nights < 0) throw invalid('"to" cannot be before "from".');
  if (nights > MAX_AVAILABILITY_NIGHTS) throw invalid("That range is too long. Please ask for at most 100 years.");
  return { from, to };
}
