import { respond } from "@/lib/booking/http";
import { bookingStore } from "@/lib/booking/store";
import { parseRange } from "@/lib/booking/validate";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return respond(() => {
    const query = new URL(request.url).searchParams;
    const { from, to } = parseRange(query.get("from"), query.get("to"));
    return { nights: bookingStore().availability(from, to) };
  });
}
