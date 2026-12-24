import { availability } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";
export const GET = (request: Request) =>
  respond(() => {
    const q = new URL(request.url).searchParams;
    return { nights: availability(q.get("from"), q.get("to")) };
  });
