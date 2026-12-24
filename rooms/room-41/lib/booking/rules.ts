import { daysBetween, isRealDate } from "./dates.ts";
import { BookingError, type NewBooking, type Stay } from "./types.ts";

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** A century of nights per availability request keeps one guest from tying up the front desk. */
export const MAX_AVAILABILITY_NIGHTS = 36_600;

type Json = Record<string, unknown>;

function asObject(body: unknown): Json {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new BookingError(400, "Send the request as a JSON object.");
  }
  return body as Json;
}

function parseDate(value: unknown, field: string): string {
  if (value === undefined || value === null || value === "") {
    throw new BookingError(400, `Please give a ${field} date.`);
  }
  if (!isRealDate(value)) {
    throw new BookingError(400, `The ${field} date must be a real calendar date written as YYYY-MM-DD.`);
  }
  return value;
}

function parseFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new BookingError(400, `"${field}" must be true or false.`);
  return value;
}

export function parseStay(body: unknown): Stay {
  const input = asObject(body);
  const checkIn = parseDate(input.checkIn, "check-in");
  const checkOut = parseDate(input.checkOut, "check-out");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw new BookingError(400, "Check-out must be at least one night after check-in.");
  if (nights > MAX_NIGHTS) throw new BookingError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
  return { checkIn, checkOut };
}

export function parseNewBooking(body: unknown): NewBooking {
  const input = asObject(body);
  if (typeof input.guestName !== "string") throw new BookingError(400, "Please give a guest name.");
  const guestName = input.guestName.trim();
  if (guestName === "") throw new BookingError(400, "Please give a guest name.");
  // Counted in characters, not UTF-16 units, so names in every script get the same room.
  if (Array.from(guestName.normalize("NFC")).length > MAX_NAME_LENGTH) {
    throw new BookingError(400, `The guest name can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  const stay = parseStay(input);
  const hold = parseFlag(input.hold, "hold");
  const waitlist = parseFlag(input.waitlist, "waitlist");
  if (hold && waitlist) {
    throw new BookingError(400, "Choose either a hold or the waiting list, not both.");
  }
  return { guestName, ...stay, hold, waitlist };
}

export function assertNotPast(stay: Stay, today: string): void {
  if (stay.checkIn < today) throw new BookingError(400, "Check-in cannot be in the past.");
}

export function parseRange(from: unknown, to: unknown): { from: string; to: string } {
  const start = parseDate(from, "from");
  const end = parseDate(to, "to");
  const nights = daysBetween(start, end);
  if (nights < 0) throw new BookingError(400, `"to" cannot be before "from".`);
  if (nights > MAX_AVAILABILITY_NIGHTS) {
    throw new BookingError(400, `Ask for at most ${MAX_AVAILABILITY_NIGHTS} nights at a time.`);
  }
  return { from: start, to: end };
}

/** What a guest gets back for cancelling a confirmed stay on the day `today`. */
export function refundFor(totalPrice: number, checkIn: string, today: string): number {
  const days = daysBetween(today, checkIn);
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}
