import { answer, bookings, reply } from "@/lib/booking/server.ts";
import { parseRange } from "@/lib/booking/validate.ts";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return answer(() => {
    const query = new URL(request.url).searchParams;
    const { from, to } = parseRange(query.get("from"), query.get("to"));
    return reply({ nights: bookings().availability(from, to) });
  });
}
