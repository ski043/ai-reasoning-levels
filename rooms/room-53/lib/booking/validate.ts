import { MAX_AVAILABILITY_NIGHTS, MAX_STAY_NIGHTS } from "./room.ts";
import { parseDay } from "./dates.ts";
import { BookingError } from "./errors.ts";

export type Stay = { checkIn: number; checkOut: number };
export type NewBooking = Stay & {
  guestName: string;
  hold: boolean;
  waitlist: boolean;
};

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new BookingError(400, "Please send your request as a JSON object.");
  }
  return body as Record<string, unknown>;
}

function requireDay(value: unknown, field: string): number {
  if (value === undefined || value === null || value === "") {
    throw new BookingError(400, `Please give a ${field} date (YYYY-MM-DD).`);
  }
  const day = parseDay(value);
  if (day === null) {
    throw new BookingError(
      400,
      `The ${field} date must be a real calendar date written as YYYY-MM-DD.`,
    );
  }
  return day;
}

/** The date rules shared by new bookings and date changes. */
function validateStay(
  body: Record<string, unknown>,
  today: number,
): Stay {
  const checkIn = requireDay(body.checkIn, "check-in");
  const checkOut = requireDay(body.checkOut, "check-out");
  if (checkIn < today) {
    throw new BookingError(400, "The check-in date cannot be in the past.");
  }
  if (checkOut <= checkIn) {
    throw new BookingError(
      400,
      "The check-out date must be after the check-in date.",
    );
  }
  if (checkOut - checkIn > MAX_STAY_NIGHTS) {
    throw new BookingError(
      400,
      `A stay can be at most ${MAX_STAY_NIGHTS} nights.`,
    );
  }
  return { checkIn, checkOut };
}

function optionalFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") {
    throw new BookingError(400, `"${field}" must be true or false.`);
  }
  return value;
}

export function validateNewBooking(body: unknown, today: number): NewBooking {
  const obj = asObject(body);
  if (typeof obj.guestName !== "string") {
    throw new BookingError(400, "Please tell us the guest's name.");
  }
  const guestName = obj.guestName.trim();
  // Count characters, not UTF-16 units, so names in any script get 100.
  const length = [...guestName].length;
  if (length < 1) {
    throw new BookingError(400, "Please tell us the guest's name.");
  }
  if (length > 100) {
    throw new BookingError(400, "The guest name can be at most 100 characters.");
  }
  const stay = validateStay(obj, today);
  const hold = optionalFlag(obj.hold, "hold");
  const waitlist = optionalFlag(obj.waitlist, "waitlist");
  if (hold && waitlist) {
    throw new BookingError(
      400,
      "A stay can be held or put on the waiting list, but not both.",
    );
  }
  return { guestName, ...stay, hold, waitlist };
}

export function validateMove(body: unknown, today: number): Stay {
  return validateStay(asObject(body), today);
}

export function validateRange(
  from: unknown,
  to: unknown,
): { from: number; to: number } {
  const start = requireDay(from, "from");
  const end = requireDay(to, "to");
  if (end < start) {
    throw new BookingError(400, 'The "to" date must not be before "from".');
  }
  if (end - start > MAX_AVAILABILITY_NIGHTS) {
    throw new BookingError(
      400,
      "That date range is too long. Please ask for fewer nights at a time.",
    );
  }
  return { from: start, to: end };
}
