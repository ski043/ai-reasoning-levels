import { NextResponse } from "next/server";
import { handleApiError, parseJsonObject } from "@/lib/api";
import { cancelBooking, getBookingById, moveBooking } from "@/lib/db";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = getBookingById(id);
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await parseJsonObject(request);
    const booking = moveBooking(id, {
      checkIn: body.checkIn,
      checkOut: body.checkOut,
    });
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = cancelBooking(id);
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
