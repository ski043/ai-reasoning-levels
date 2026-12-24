import { readJson, respond } from "@/lib/booking/http";
import { bookingStore } from "@/lib/booking/store";
import { parseStay } from "@/lib/booking/validate";

export const dynamic = "force-dynamic";

type Context = RouteContext<"/api/bookings/[id]">;

export function GET(_request: Request, { params }: Context) {
  return respond(async () => bookingStore().get((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    return bookingStore().move(id, parseStay(await readJson(request)));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => bookingStore().cancel((await params).id));
}
