import { daysBetween, isRealDate, nightCount } from "./dates.ts";
import { BookingError } from "./errors.ts";
import type { IsoDate, Stay } from "./types.ts";
import { readableDate } from "./wording.ts";

export const MAX_NAME_LENGTH = 100;
export const MAX_NIGHTS = 30;
/**
 * More than five hundred years. The server can do nothing else while it writes such an answer, which takes it about
 * a sixth of a second. Named in README.md, because SPEC.md knows no limit.
 */
export const MAX_AVAILABILITY_NIGHTS = 200_000;

export interface BookingRequest {
  guestName: string;
  stay: Stay;
  hold: boolean;
  waitlist: boolean;
}

/** Checks everything about a new booking that does not depend on today's date. Unknown fields are ignored. */
export function parseBookingRequest(body: unknown): BookingRequest {
  const fields = requireObject(body);
  const request: BookingRequest = {
    guestName: parseGuestName(fields.guestName),
    stay: parseStayFields(fields),
    hold: parseFlag(fields, "hold"),
    waitlist: parseFlag(fields, "waitlist"),
  };
  if (request.hold && request.waitlist) {
    throw invalid("Please ask for either a hold or the waiting list, not for both at once.");
  }
  return request;
}

/** Checks the new dates for a booking that is to be moved, again without looking at today's date. */
export function parseStay(body: unknown): Stay {
  return parseStayFields(requireObject(body));
}

export function requireNotInPast(stay: Stay, today: IsoDate): void {
  if (stay.checkIn < today) {
    throw invalid(
      `Check-in on ${readableDate(stay.checkIn)} is in the past. The earliest possible day is today, ${readableDate(today)} (UTC).`,
    );
  }
}

export function requireAvailabilityRange(from: unknown, to: unknown): { from: IsoDate; to: IsoDate } {
  const start = parseDate(from, 'first night ("from")');
  const end = parseDate(to, 'end date ("to")');
  const nights = daysBetween(start, end);
  if (nights < 0) throw invalid('The end date ("to") must not be earlier than the first night ("from").');
  if (nights > MAX_AVAILABILITY_NIGHTS) {
    throw invalid(`Please ask for at most ${MAX_AVAILABILITY_NIGHTS} nights at a time.`);
  }
  return { from: start, to: end };
}

function requireObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid('Please send the details as a JSON object, for example { "checkIn": "2027-03-01", ... }.');
  }
  return body as Record<string, unknown>;
}

function parseGuestName(value: unknown): string {
  if (typeof value !== "string") throw invalid('Please tell us your name as a text in "guestName".');
  const name = value.trim();
  // Counted in code points, so that an emoji is one character and not two.
  const length = [...name].length;
  if (length === 0) throw invalid("Please tell us your name. It cannot be empty.");
  if (length > MAX_NAME_LENGTH) throw invalid(`Please shorten your name to ${MAX_NAME_LENGTH} characters or fewer.`);
  return name;
}

function parseStayFields(fields: Record<string, unknown>): Stay {
  const stay: Stay = {
    checkIn: parseDate(fields.checkIn, "check-in date"),
    checkOut: parseDate(fields.checkOut, "check-out date"),
  };
  const nights = nightCount(stay);
  if (nights < 1) throw invalid("Check-out must be at least one day after check-in.");
  if (nights > MAX_NIGHTS) {
    throw invalid(`A stay can be at most ${MAX_NIGHTS} nights long. These dates make ${nights}.`);
  }
  return stay;
}

function parseDate(value: unknown, name: string): IsoDate {
  if (!isRealDate(value)) {
    throw invalid(`The ${name} must be a real calendar date written as YYYY-MM-DD, such as 2027-03-01.`);
  }
  return value;
}

function parseFlag(fields: Record<string, unknown>, field: "hold" | "waitlist"): boolean {
  const value = fields[field];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw invalid(`Please set "${field}" to true or false.`);
  return value;
}

function invalid(message: string): BookingError {
  return new BookingError("invalid", message);
}
