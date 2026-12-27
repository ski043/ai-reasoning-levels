import { dayOfTime, formatDay, parseDay } from "../dates";
import { MAX_NAME_LENGTH, MAX_NIGHTS } from "../room-info";
import { ApiError } from "./errors";

/** A sanity limit (about a century) so one request cannot exhaust memory. */
const MAX_AVAILABILITY_NIGHTS = 36_600;

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "Please send the details as a JSON object.");
  }
  return body as Record<string, unknown>;
}

function requireDay(value: unknown, field: string): number {
  if (value === undefined || value === null || value === "") {
    throw new ApiError(400, `Please give a ${field} date.`);
  }
  const day = parseDay(value);
  if (day === null) {
    throw new ApiError(400, `The ${field} date must be a real date written as YYYY-MM-DD.`);
  }
  return day;
}

/** Date rules shared by new bookings and date changes. */
function requireStay(body: Record<string, unknown>, now: number) {
  const checkIn = requireDay(body.checkIn, "check-in");
  const checkOut = requireDay(body.checkOut, "check-out");
  if (checkIn < dayOfTime(now)) {
    throw new ApiError(400, "Check-in can't be in the past — today (UTC) is the earliest.");
  }
  const nights = checkOut - checkIn;
  if (nights < 1) {
    throw new ApiError(400, "Check-out must be at least one day after check-in.");
  }
  if (nights > MAX_NIGHTS) {
    throw new ApiError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
  }
  return { checkIn: formatDay(checkIn), checkOut: formatDay(checkOut), nights };
}

function optionalFlag(body: Record<string, unknown>, field: string): boolean {
  const value = body[field];
  if (value === undefined) return false;
  if (typeof value !== "boolean") {
    throw new ApiError(400, `"${field}" must be true or false.`);
  }
  return value;
}

export function validateNewBooking(input: unknown, now: number) {
  const body = asObject(input);
  if (typeof body.guestName !== "string") {
    throw new ApiError(400, "Please tell us the guest's name.");
  }
  const guestName = body.guestName.trim();
  const length = [...guestName].length;
  if (length < 1) throw new ApiError(400, "Please tell us the guest's name.");
  if (length > MAX_NAME_LENGTH) {
    throw new ApiError(400, `A guest name can be at most ${MAX_NAME_LENGTH} characters.`);
  }
  const stay = requireStay(body, now);
  const hold = optionalFlag(body, "hold");
  const waitlist = optionalFlag(body, "waitlist");
  if (hold && waitlist) {
    throw new ApiError(400, "Choose either a hold or the waiting list, not both.");
  }
  return { guestName, hold, waitlist, ...stay };
}

export function validateDateChange(input: unknown, now: number) {
  return requireStay(asObject(input), now);
}

export function validateRange(from: string | null, to: string | null) {
  const start = requireDay(from, "from");
  const end = requireDay(to, "to");
  if (end < start) throw new ApiError(400, '"to" must not be before "from".');
  if (end - start > MAX_AVAILABILITY_NIGHTS) {
    throw new ApiError(400, "Please ask about a hundred years at most.");
  }
  return { start, end };
}
