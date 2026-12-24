import { bookings } from "@/lib/booking";
import { answer, json, readJson } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

type Context = RouteContext<"/api/bookings/[id]">;

export function GET(_request: Request, { params }: Context) {
  return answer(async () => json(bookings().get((await params).id)));
}

export function PATCH(request: Request, { params }: Context) {
  return answer(async () => json(bookings().move((await params).id, await readJson(request))));
}

export function DELETE(_request: Request, { params }: Context) {
  return answer(async () => json(bookings().cancel((await params).id)));
}
