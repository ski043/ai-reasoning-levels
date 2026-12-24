import { NextResponse } from "next/server";
import { ROOM_DETAILS } from "@/lib/room-config";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(ROOM_DETAILS, { status: 200 });
}
