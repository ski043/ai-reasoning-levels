import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-response";
import { getAvailability } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const result = getAvailability(from, to);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
