import { NextRequest, NextResponse } from "next/server";
import { createBooking, listBookings } from "@/lib/booking-db";
import { handleApiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = listBookings();
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json();
    const booking = createBooking(body);
    return NextResponse.json(booking, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
