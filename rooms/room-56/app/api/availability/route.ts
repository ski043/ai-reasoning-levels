import { NextRequest, NextResponse } from "next/server";

import { handleRouteError } from "@/lib/api-helpers";
import { getAvailability } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const from = request.nextUrl.searchParams.get("from");
    const to = request.nextUrl.searchParams.get("to");
    const result = getAvailability(from, to);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}
