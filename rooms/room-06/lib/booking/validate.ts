import { addDays, daysBetween, isRealDate } from "./dates.ts";
import { invalid } from "./errors.ts";

export const MAX_NAME_LENGTH = 100;
export const MAX_NIGHTS = 30;
/** Far beyond any real request; it only stops one call from asking for millions of nights. */
export const MAX_AVAILABILITY_NIGHTS = 36_600;

export type Stay = { checkIn: string; checkOut: string };
export type NewBooking = Stay & { guestName: string; hold: boolean; waitlist: boolean };

type Body = Record<string, unknown>;

export function requireObject(body: unknown): Body {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("Send the request as a JSON object.");
  }
  return body as Body;
}

function requireDate(value: unknown, field: string): string {
  if (value === undefined || value === null || value === "") {
    throw invalid(`Please give a ${field} date.`);
  }
  if (!isRealDate(value)) {
    throw invalid(`The ${field} date must be a real date written as YYYY-MM-DD.`);
  }
  return value;
}

export function parseStay(input: unknown, today: string): Stay {
  const body = requireObject(input);
  const checkIn = requireDate(body.checkIn, "checkIn");
  const checkOut = requireDate(body.checkOut, "checkOut");
  if (checkIn < today) throw invalid("Check-in cannot be in the past.");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw invalid("Check-out must be at least one night after check-in.");
  if (nights > MAX_NIGHTS) throw invalid(`A stay can be at most ${MAX_NIGHTS} nights.`);
  return { checkIn, checkOut };
}

function parseFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw invalid(`"${field}" must be true or false.`);
  return value;
}

export function parseNewBooking(input: unknown, today: string): NewBooking {
  const body = requireObject(input);
  if (typeof body.guestName !== "string") throw invalid("Please give the guest's name.");
  const guestName = body.guestName.trim();
  // Counted in code points, so an emoji or a rare letter counts as one character.
  const length = [...guestName].length;
  if (length < 1) throw invalid("Please give the guest's name.");
  if (length > MAX_NAME_LENGTH) {
    throw invalid(`The guest's name can be at most ${MAX_NAME_LENGTH} characters.`);
  }
  const hold = parseFlag(body.hold, "hold");
  const waitlist = parseFlag(body.waitlist, "waitlist");
  if (hold && waitlist) {
    throw invalid("Choose either a hold or the waiting list, not both.");
  }
  return { guestName, ...parseStay(body, today), hold, waitlist };
}

export function parseRange(from: string | null, to: string | null): { from: string; to: string } {
  const start = requireDate(from, "from");
  const end = requireDate(to, "to");
  if (end < start) throw invalid('The "to" date must not be before the "from" date.');
  if (end > addDays(start, MAX_AVAILABILITY_NIGHTS)) {
    throw invalid(`Ask for at most ${MAX_AVAILABILITY_NIGHTS} nights at a time.`);
  }
  return { from: start, to: end };
}
