// Request validation. Everything here is pure: "today" is passed in by the caller,
// who takes it from the single timestamp of the request's transaction.

import { parseDate } from './dates';
import { badRequest } from './errors';

export const MAX_STAY_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/**
 * Longest availability window that will be listed: a century, about 1.3 MB of JSON.
 * SPEC.md names no limit; this only stops a query for millions of nights.
 */
export const MAX_RANGE_NIGHTS = 36_600;

export interface Stay {
  checkIn: string;
  checkOut: string;
  nights: number;
}

export interface NewBooking extends Stay {
  guestName: string;
  hold: boolean;
  waitlist: boolean;
}

export interface NightRange {
  fromDay: number;
  toDay: number;
}

type Body = Record<string, unknown>;

export function parseBody(text: string): Body {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw badRequest('The request body must be valid JSON.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw badRequest('The request body must be a JSON object.');
  }
  return value as Body;
}

function guestName(value: unknown): string {
  if (typeof value !== 'string') throw badRequest("Please tell us the guest's name.");
  // toWellFormed keeps the stored name identical to the one returned (lone surrogates cannot be stored).
  const name = value.trim().toWellFormed();
  if (name.length === 0) throw badRequest("Please tell us the guest's name.");
  // A code point is at most two UTF-16 units, which bounds the work before counting.
  if (name.length > MAX_NAME_LENGTH * 2 || [...name].length > MAX_NAME_LENGTH) {
    throw badRequest(`A guest name can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  return name;
}

function stay(body: Body, today: number): Stay {
  const from = parseDate(body.checkIn);
  if (from === null) throw badRequest('Check-in must be a real date written as YYYY-MM-DD.');
  const to = parseDate(body.checkOut);
  if (to === null) throw badRequest('Check-out must be a real date written as YYYY-MM-DD.');
  if (from < today) throw badRequest('Check-in cannot be in the past.');
  const nights = to - from;
  if (nights < 1) throw badRequest('Check-out must be at least one night after check-in.');
  if (nights > MAX_STAY_NIGHTS) throw badRequest(`A stay can be at most ${MAX_STAY_NIGHTS} nights.`);
  return { checkIn: body.checkIn as string, checkOut: body.checkOut as string, nights };
}

function flag(body: Body, key: 'hold' | 'waitlist'): boolean {
  if (!Object.hasOwn(body, key)) return false;
  const value = body[key];
  if (typeof value !== 'boolean') throw badRequest(`"${key}" must be true or false.`);
  return value;
}

/** Body of POST /api/bookings. Unknown fields (price, status, id ...) are ignored. */
export function validateNewBooking(text: string, today: number): NewBooking {
  const body = parseBody(text);
  const name = guestName(body.guestName);
  const dates = stay(body, today);
  const hold = flag(body, 'hold');
  const waitlist = flag(body, 'waitlist');
  if (hold && waitlist) throw badRequest('A booking can be held or wait-listed, but not both at once.');
  return { guestName: name, ...dates, hold, waitlist };
}

/** Body of PATCH /api/bookings/{id}. */
export function validateMove(text: string, today: number): Stay {
  return stay(parseBody(text), today);
}

/** Query of GET /api/availability. */
export function validateRange(params: URLSearchParams): NightRange {
  const fromDay = parseDate(params.get('from'));
  if (fromDay === null) throw badRequest('"from" must be a real date written as YYYY-MM-DD.');
  const toDay = parseDate(params.get('to'));
  if (toDay === null) throw badRequest('"to" must be a real date written as YYYY-MM-DD.');
  if (toDay < fromDay) throw badRequest('"to" cannot be earlier than "from".');
  if (toDay - fromDay > MAX_RANGE_NIGHTS) {
    throw badRequest(`Please ask for at most ${MAX_RANGE_NIGHTS} nights at a time.`);
  }
  return { fromDay, toDay };
}
