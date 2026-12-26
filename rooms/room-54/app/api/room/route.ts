import { NextResponse } from "next/server";
import { getRoom } from "@/lib/booking-db";
import { handleApiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(getRoom(), { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
