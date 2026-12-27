import { refuseMethods, respond } from "@/lib/booking/http";
import { ROOM_DETAILS } from "@/lib/booking/roomDetails";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return respond(200, () => ROOM_DETAILS);
}

export const { POST, PUT, PATCH, DELETE, OPTIONS } = refuseMethods(["GET", "HEAD"]);
