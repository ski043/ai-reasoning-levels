import { ROOM } from "@/lib/booking";
import { respond } from "@/lib/http";
export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => ({ status: 200, body: ROOM }));
}
