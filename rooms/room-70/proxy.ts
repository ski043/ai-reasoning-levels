import { NextResponse } from "next/server";
import { bookingNotFound } from "@/lib/booking/errors";
import { refuse } from "@/lib/booking/http";

/** Only API addresses with a "%" come through here. No real booking id has one. */
export const config = { matcher: "/api/(.*%.*)" };

/**
 * Next cannot decode an address such as /api/bookings/%ZZ and would answer with a plain "Internal Server Error"
 * before any route is asked. To a guest it is simply a booking that does not exist.
 */
export function proxy(request: Request): Response {
  try {
    decodeURIComponent(new URL(request.url).pathname);
    return NextResponse.next();
  } catch {
    return refuse(bookingNotFound());
  }
}
