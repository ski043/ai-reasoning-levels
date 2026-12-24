import { respond } from "@/lib/http";
import { ROOM } from "@/lib/room";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => ROOM);
}
