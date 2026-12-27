import { availability } from "@/lib/server/bookings";
import { handle, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const params = new URL(request.url).searchParams;
    return json({ nights: availability(params.get("from"), params.get("to")) });
  });
}
