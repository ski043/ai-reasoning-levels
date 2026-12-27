import { respond } from "@/lib/booking/http";
import { getAvailability } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  return respond(() => ({ nights: getAvailability(query.get("from"), query.get("to")) }));
}
