import { NextResponse } from "next/server";

import { handleRouteError, parseJsonObject } from "@/lib/api-helpers";
import { cancelBooking, getBookingById, moveBooking } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    const booking = getBookingById(id);
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    const body = await parseJsonObject(request);
    const booking = moveBooking(id, {
      checkIn: body.checkIn,
      checkOut: body.checkOut,
    });
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    const booking = cancelBooking(id);
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}
