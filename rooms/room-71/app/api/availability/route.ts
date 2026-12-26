import { availability } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return respond(() => availability(q.get("from"), q.get("to")));
}
