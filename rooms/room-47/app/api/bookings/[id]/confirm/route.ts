import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api";
import { confirmBooking } from "@/lib/db";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = confirmBooking(id);
    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
