import { availability } from "@/lib/server/bookings";
import { handle, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const query = new URL(request.url).searchParams;
    return json({ nights: availability(query.get("from"), query.get("to")) });
  });
}
