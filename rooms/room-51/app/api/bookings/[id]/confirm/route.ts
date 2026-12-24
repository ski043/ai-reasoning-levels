import { respond } from "@/lib/booking/http";
import { bookingStore } from "@/lib/booking/store";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: RouteContext<"/api/bookings/[id]/confirm">) {
  return respond(async () => bookingStore().confirm((await params).id));
}
