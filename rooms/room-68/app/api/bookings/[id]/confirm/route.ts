import { respond } from "@/lib/booking/http";
import { confirmBooking } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: RouteContext<"/api/bookings/[id]/confirm">) {
  return respond(async () => confirmBooking((await params).id));
}
