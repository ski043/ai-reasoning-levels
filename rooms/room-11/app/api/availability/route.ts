import { respond } from "@/lib/booking/http";
import { availability } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return respond(() => availability(params.get("from"), params.get("to")));
}
