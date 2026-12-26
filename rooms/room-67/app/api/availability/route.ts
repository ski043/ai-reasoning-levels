import { getAvailability } from "@/lib/bookings";
import { json, respond } from "@/lib/http";
import { parseRange } from "@/lib/validation";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return respond(() => {
    const { from, to } = parseRange(new URL(request.url).searchParams);
    return json({ nights: getAvailability(from, to) });
  });
}
