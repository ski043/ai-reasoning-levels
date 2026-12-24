import { NextResponse } from "next/server";
import { jsonError, parseJsonObject } from "@/lib/api-helpers";
import { createBooking, listAllBookings } from "@/lib/booking-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const data = listAllBookings();
  return NextResponse.json(data, { status: 200 });
}

export async function POST(request: Request) {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) {
    return jsonError(400, parsed.error);
  }

  const { guestName, checkIn, checkOut, hold, waitlist } = parsed.body;
  const result = createBooking({
    guestName,
    checkIn,
    checkOut,
    hold,
    waitlist,
  });

  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return NextResponse.json(result.data, { status: result.status });
}
