import { json } from "@/lib/server/http";
import { ROOM } from "@/lib/shared/room";

export const dynamic = "force-dynamic";

export function GET() {
  return json(ROOM);
}
