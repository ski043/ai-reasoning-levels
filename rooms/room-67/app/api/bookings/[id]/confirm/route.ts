import { confirmBooking } from "@/lib/bookings";
import { json, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: RouteContext<"/api/bookings/[id]/confirm">) {
  return respond(async () => json(confirmBooking((await params).id)));
}
