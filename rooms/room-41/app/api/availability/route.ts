import { json, respond } from "@/lib/booking/http";
import { parseRange } from "@/lib/booking/rules";
import { bookings } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return respond(() => {
    const query = new URL(request.url).searchParams;
    const { from, to } = parseRange(query.get("from"), query.get("to"));
    return json({ nights: bookings().availability(from, to) });
  });
}
