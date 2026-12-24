import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { confirmBooking } from "@/lib/booking-store";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const result = confirmBooking(id);
  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return NextResponse.json(result.data, { status: result.status });
}
