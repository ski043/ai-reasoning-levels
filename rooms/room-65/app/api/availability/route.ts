import { availability } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  respond(() => {
    const { searchParams } = new URL(request.url);
    return { nights: availability(searchParams.get("from"), searchParams.get("to")) };
  });
