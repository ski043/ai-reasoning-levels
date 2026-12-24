import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { getAvailability } from "@/lib/booking-store";
import { diffDays, isValidCalendarDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

const MAX_RANGE_DAYS = 3660;

export async function GET(request: NextRequest) {
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");

  if (!isValidCalendarDate(from)) {
    return jsonError(400, "Query parameter 'from' must be a valid calendar date (YYYY-MM-DD).");
  }
  if (!isValidCalendarDate(to)) {
    return jsonError(400, "Query parameter 'to' must be a valid calendar date (YYYY-MM-DD).");
  }

  const span = diffDays(from, to);
  if (span < 0) {
    return jsonError(400, "Query parameter 'to' must not be earlier than 'from'.");
  }
  if (span > MAX_RANGE_DAYS) {
    return jsonError(400, `Date range cannot exceed ${MAX_RANGE_DAYS} days.`);
  }

  const data = getAvailability(from, to);
  return NextResponse.json(data, { status: 200 });
}
