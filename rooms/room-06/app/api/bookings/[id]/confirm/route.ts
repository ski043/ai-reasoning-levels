import { answer, bookings, reply } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: RouteContext<"/api/bookings/[id]/confirm">) {
  return answer(async () => reply(bookings().confirm((await params).id)));
}
