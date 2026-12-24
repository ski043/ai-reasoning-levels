import { NextResponse } from "next/server";
import { jsonError, parseJsonObject } from "@/lib/api-helpers";
import { cancelBooking, getBookingById, moveBooking } from "@/lib/booking-store";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const result = getBookingById(id);
  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return NextResponse.json(result.data, { status: result.status });
}

export async function PATCH(request: Request, context: RouteContext) {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) {
    return jsonError(400, parsed.error);
  }

  const { id } = await context.params;
  const result = moveBooking(id, {
    checkIn: parsed.body.checkIn,
    checkOut: parsed.body.checkOut,
  });

  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return NextResponse.json(result.data, { status: result.status });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const result = cancelBooking(id);
  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return NextResponse.json(result.data, { status: result.status });
}
