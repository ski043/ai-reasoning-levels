import { daysBetween, isRealDate } from "./dates";
import { invalid } from "./errors";
import { MAX_AVAILABILITY_NIGHTS, MAX_NAME_LENGTH, MAX_NIGHTS } from "./room";

export interface StayRequest {
  checkIn: string;
  checkOut: string;
}

export interface BookingRequest extends StayRequest {
  guestName: string;
  hold: boolean;
  waitlist: boolean;
}

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("The request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function parseFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") {
    throw invalid(`"${field}" must be true or false.`);
  }
  return value;
}

function parseGuestName(value: unknown): string {
  if (typeof value !== "string") {
    throw invalid("Please give the name the room should be booked under.");
  }
  const name = value.trim();
  // Counted in characters, not UTF-16 units, so an emoji counts once.
  const length = [...name].length;
  if (length === 0) {
    throw invalid("Please give the name the room should be booked under.");
  }
  if (length > MAX_NAME_LENGTH) {
    throw invalid(`The guest name can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  // Half of a surrogate pair cannot be stored as text without being altered.
  if (!name.isWellFormed()) {
    throw invalid("The guest name contains characters that are not valid text.");
  }
  return name;
}

/** The date rules shared by new bookings and by moves. */
export function parseStay(body: unknown, today: string): StayRequest {
  const { checkIn, checkOut } = asObject(body);
  if (!isRealDate(checkIn)) {
    throw invalid("The check-in date must be a real date, written as YYYY-MM-DD.");
  }
  if (!isRealDate(checkOut)) {
    throw invalid("The check-out date must be a real date, written as YYYY-MM-DD.");
  }
  if (checkIn < today) {
    throw invalid("The check-in date is in the past. Please choose today or later.");
  }
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) {
    throw invalid("The check-out date must be after the check-in date.");
  }
  if (nights > MAX_NIGHTS) {
    throw invalid(`A stay can be at most ${MAX_NIGHTS} nights long.`);
  }
  return { checkIn, checkOut };
}

export function parseBookingRequest(body: unknown, today: string): BookingRequest {
  const fields = asObject(body);
  const guestName = parseGuestName(fields.guestName);
  const stay = parseStay(fields, today);
  const hold = parseFlag(fields.hold, "hold");
  const waitlist = parseFlag(fields.waitlist, "waitlist");
  if (hold && waitlist) {
    throw invalid("Choose either a hold or the waiting list, not both.");
  }
  return { guestName, ...stay, hold, waitlist };
}

export function parseRange(params: URLSearchParams): { from: string; to: string } {
  const from = params.get("from");
  const to = params.get("to");
  if (!isRealDate(from)) {
    throw invalid('"from" must be a real date, written as YYYY-MM-DD.');
  }
  if (!isRealDate(to)) {
    throw invalid('"to" must be a real date, written as YYYY-MM-DD.');
  }
  const nights = daysBetween(from, to);
  if (nights < 0) {
    throw invalid('"to" must not be before "from".');
  }
  if (nights > MAX_AVAILABILITY_NIGHTS) {
    throw invalid("That range is too long. Please ask for at most 100 years at a time.");
  }
  return { from, to };
}
