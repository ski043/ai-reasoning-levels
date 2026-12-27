import { availability } from "@/lib/server/bookings";
import { respond } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  return respond(() => ({ nights: availability(query.get("from"), query.get("to")) }));
}
