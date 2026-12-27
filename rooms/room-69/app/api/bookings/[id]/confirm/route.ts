import { answer, bookingDesk, wrongMethod } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: RouteContext<"/api/bookings/[id]/confirm">) {
  return answer(async () => bookingDesk().confirm((await params).id));
}

export { wrongMethod as GET, wrongMethod as PUT, wrongMethod as PATCH, wrongMethod as DELETE };
