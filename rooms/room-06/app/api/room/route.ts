import { ROOM } from "@/lib/booking/room.ts";
import { reply } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

export function GET() {
  return reply(ROOM);
}
