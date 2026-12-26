import { getAvailability } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (request: Request) => {
  const query = new URL(request.url).searchParams;
  return respond(() => ({ nights: getAvailability(query.get("from"), query.get("to")) }));
};
