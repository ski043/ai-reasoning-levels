import { NextResponse } from "next/server";
import { handleApiError, parseJsonBody } from "@/lib/api-response";
import { createBooking, listBookings } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

export function GET() {
  try {
    const result = listBookings();
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request);
    const booking = createBooking(body);
    return NextResponse.json(booking, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
