import { json, respond } from "@/lib/server/http";
import { bookingStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: RouteContext<"/api/bookings/[id]/confirm">) {
  return respond(async () => json(bookingStore().confirm((await params).id)));
}
