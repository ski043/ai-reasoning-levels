import { respond } from "@/lib/booking/http";
import { getAvailability } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return respond(() => ({ nights: getAvailability(new URL(request.url).searchParams) }));
}
