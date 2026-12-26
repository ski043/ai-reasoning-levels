import { json } from "@/lib/http";
import { ROOM } from "@/lib/room";

export const dynamic = "force-dynamic";

export function GET() {
  return json(ROOM);
}
