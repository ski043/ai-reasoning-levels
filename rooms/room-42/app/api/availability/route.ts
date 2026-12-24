import { NextResponse } from "next/server";
import { ApiError, getAvailability } from "@/lib/booking-db";
import { handleApiError } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (!from || !to) {
      throw new ApiError(
        400,
        "Both 'from' and 'to' query parameters are required (YYYY-MM-DD)."
      );
    }
    const nights = getAvailability(from, to);
    return NextResponse.json({ nights }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
