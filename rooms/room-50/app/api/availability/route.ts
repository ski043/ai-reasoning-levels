import { bookings } from "@/lib/booking";
import { answer, json } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return answer(() => {
    const query = new URL(request.url).searchParams;
    return json({ nights: bookings().availability(query.get("from"), query.get("to")) });
  });
}
