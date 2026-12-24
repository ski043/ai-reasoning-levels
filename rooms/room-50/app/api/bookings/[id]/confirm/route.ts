import { bookings } from "@/lib/booking";
import { answer, json } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: RouteContext<"/api/bookings/[id]/confirm">) {
  return answer(async () => json(bookings().confirm((await params).id)));
}
