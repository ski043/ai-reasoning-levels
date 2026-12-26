import { NextResponse } from "next/server";
import { createBooking, listBookings } from "@/lib/booking-db";
import { handleApiError, readJsonBody } from "@/lib/api-response";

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
    const body = await readJsonBody(request);
    const booking = createBooking(body);
    return NextResponse.json(booking, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
