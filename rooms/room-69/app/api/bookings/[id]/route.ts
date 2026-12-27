import { answer, bookingDesk, readJson, wrongMethod } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

type Context = RouteContext<"/api/bookings/[id]">;

export function GET(_request: Request, { params }: Context) {
  return answer(async () => bookingDesk().get((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return answer(async () => bookingDesk().move((await params).id, await readJson(request)));
}

export function DELETE(_request: Request, { params }: Context) {
  return answer(async () => bookingDesk().cancel((await params).id));
}

export { wrongMethod as POST, wrongMethod as PUT };
