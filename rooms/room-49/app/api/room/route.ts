import { jsonResponse } from "@/lib/http";
import { ROOM_DETAILS } from "@/lib/room-config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  return jsonResponse(ROOM_DETAILS, 200);
}
