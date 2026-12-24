import { ROOM_INFO } from "@/lib/booking/config";
import { jsonResponse } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export async function GET() {
  return jsonResponse(ROOM_INFO, 200);
}
