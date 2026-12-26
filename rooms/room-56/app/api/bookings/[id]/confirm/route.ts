import { NextResponse } from "next/server";

import { handleRouteError } from "@/lib/api-helpers";
import { confirmBooking } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    const booking = confirmBooking(id);
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}
