import { answer, json } from "@/lib/booking/http";
import { ROOM } from "@/lib/booking/room";

export const dynamic = "force-dynamic";

export function GET() {
  return answer(() => json(ROOM));
}
