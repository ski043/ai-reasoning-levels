import { NextRequest, NextResponse } from "next/server";
import { confirmBooking } from "@/lib/booking-db";
import { handleApiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const booking = confirmBooking(id);
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
