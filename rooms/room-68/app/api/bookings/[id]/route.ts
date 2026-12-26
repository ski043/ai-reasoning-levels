import { readJson, respond } from "@/lib/booking/http";
import { cancelBooking, getBooking, moveBooking } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

type Context = RouteContext<"/api/bookings/[id]">;

export function GET(_request: Request, { params }: Context) {
  return respond(async () => getBooking((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    // An unknown booking is a 404, whatever the body says.
    getBooking(id);
    return moveBooking(id, await readJson(request));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => cancelBooking((await params).id));
}
