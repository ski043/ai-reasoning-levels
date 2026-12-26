import { ROOM } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => ROOM);
}
