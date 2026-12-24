import { json, respond } from "@/lib/server/http";
import { bookingStore } from "@/lib/server/store";
import { parseRange } from "@/lib/server/validation";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return respond(() => {
    const range = parseRange(new URL(request.url).searchParams);
    return json({ nights: bookingStore().availability(range) });
  });
}
