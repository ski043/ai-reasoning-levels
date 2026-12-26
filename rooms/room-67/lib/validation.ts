import { daysBetween, isRealDate } from "./dates";
import { invalid } from "./errors";
import { MAX_NAME_LENGTH, MAX_NIGHTS } from "./room";

export interface Stay {
  checkIn: string;
  checkOut: string;
}

/** "Today" is only known once the request holds the database lock, so that check runs later. */
interface CheckedStay extends Stay {
  assertNotPast(today: string): void;
}

export interface NewBooking extends CheckedStay {
  guestName: string;
  hold: boolean;
  waitlist: boolean;
}

/** About ten years: enough for any calendar, small enough that one request cannot stall the hotel. */
const MAX_AVAILABILITY_NIGHTS = 3660;

export function parseObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("The request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function parseDate(value: unknown, field: string): string {
  if (value === undefined || value === null || value === "") throw invalid(`Please give a ${field} date.`);
  if (!isRealDate(value)) throw invalid(`${field} must be a real date in the form YYYY-MM-DD.`);
  return value;
}

export function parseStay(body: Record<string, unknown>): CheckedStay {
  const checkIn = parseDate(body.checkIn, "checkIn");
  const checkOut = parseDate(body.checkOut, "checkOut");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw invalid("checkOut must be after checkIn. The shortest stay is 1 night.");
  if (nights > MAX_NIGHTS) throw invalid(`The longest stay is ${MAX_NIGHTS} nights.`);
  return {
    checkIn,
    checkOut,
    assertNotPast(today) {
      if (checkIn < today) throw invalid("checkIn cannot be in the past.");
    },
  };
}

function parseFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw invalid(`${field} must be true or false.`);
  return value;
}

export function parseNewBooking(input: unknown): NewBooking {
  const body = parseObject(input);
  if (typeof body.guestName !== "string") throw invalid("Please give a guestName.");
  const guestName = body.guestName.trim();
  const length = [...guestName].length;
  if (length < 1) throw invalid("Please give a guestName.");
  if (length > MAX_NAME_LENGTH) throw invalid(`guestName can be at most ${MAX_NAME_LENGTH} characters long.`);
  const hold = parseFlag(body.hold, "hold");
  const waitlist = parseFlag(body.waitlist, "waitlist");
  if (hold && waitlist) throw invalid("Choose either hold or waitlist, not both.");
  return { guestName, hold, waitlist, ...parseStay(body) };
}

export function parseRange(params: URLSearchParams): { from: string; to: string } {
  const from = parseDate(params.get("from"), "from");
  const to = parseDate(params.get("to"), "to");
  const nights = daysBetween(from, to);
  if (nights < 0) throw invalid("to cannot be before from.");
  if (nights > MAX_AVAILABILITY_NIGHTS) {
    throw invalid(`Please ask for at most ${MAX_AVAILABILITY_NIGHTS} nights at a time.`);
  }
  return { from, to };
}
