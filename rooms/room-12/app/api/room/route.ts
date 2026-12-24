import { json, respond } from "@/lib/booking/http";
import { ROOM } from "@/lib/booking/room";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => json(ROOM));
}
