import { NextResponse } from "next/server";
import { createBooking, listBookings } from "@/lib/booking-db";
import { handleApiError, parseJsonBody } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const bookings = listBookings();
    return NextResponse.json({ bookings }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request);
    const booking = createBooking({
      guestName: body.guestName,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
      hold: body.hold,
      waitlist: body.waitlist,
    });
    return NextResponse.json(booking, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
