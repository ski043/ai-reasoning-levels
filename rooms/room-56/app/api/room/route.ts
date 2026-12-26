import { NextResponse } from "next/server";

import { ensureDatabaseReady } from "@/lib/booking-db";
import { ROOM_INFO } from "@/lib/room-config";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  ensureDatabaseReady();
  return NextResponse.json(
    {
      name: ROOM_INFO.name,
      description: ROOM_INFO.description,
      pricePerNight: ROOM_INFO.pricePerNight,
    },
    { status: 200 }
  );
}
