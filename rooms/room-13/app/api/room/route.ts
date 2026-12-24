import { ROOM } from "@/lib/booking/config";
import { jsonResponse } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export function GET() {
  return jsonResponse(ROOM);
}
