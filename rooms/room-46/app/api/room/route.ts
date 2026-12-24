import { NextResponse } from "next/server";
import { ROOM_INFO } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(ROOM_INFO, { status: 200 });
}
