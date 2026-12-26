import { NextResponse } from "next/server";

import { handleRouteError, parseJsonObject } from "@/lib/api-helpers";
import { createBooking, listBookings } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    const bookings = listBookings();
    return NextResponse.json({ bookings }, { status: 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await parseJsonObject(request);
    const booking = createBooking({
      guestName: body.guestName,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
      hold: body.hold,
      waitlist: body.waitlist,
    });
    return NextResponse.json(booking, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
