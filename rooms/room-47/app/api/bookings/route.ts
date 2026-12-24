import { NextResponse } from "next/server";
import { handleApiError, parseJsonObject } from "@/lib/api";
import { createBooking, listBookings } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = listBookings();
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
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
    return handleApiError(err);
  }
}
