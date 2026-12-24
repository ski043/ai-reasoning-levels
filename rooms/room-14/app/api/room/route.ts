import { json } from "@/lib/server/http";
import { ROOM } from "@/lib/server/room";

export const dynamic = "force-dynamic";

export function GET() {
  return json(ROOM);
}
