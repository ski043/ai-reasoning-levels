import { json, respond } from "@/lib/booking/http";
import { availability } from "@/lib/booking/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return respond(() => {
    const query = new URL(request.url).searchParams;
    return json({ nights: availability(query.get("from"), query.get("to")) });
  });
}
