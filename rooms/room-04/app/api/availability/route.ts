import { availability } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  respond(() => {
    const query = new URL(request.url).searchParams;
    return { nights: availability(query.get("from"), query.get("to")) };
  });
