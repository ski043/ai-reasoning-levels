import { respond } from "@/lib/booking/http";
import { availability } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  return respond(() => availability(query.get("from"), query.get("to")));
}
