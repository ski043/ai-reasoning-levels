import { json, readJson, respond } from "@/lib/server/http";
import { bookingStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export function GET(_request: Request, { params }: RouteContext<"/api/bookings/[id]">) {
  return respond(async () => json(bookingStore().get((await params).id)));
}

export function PATCH(request: Request, { params }: RouteContext<"/api/bookings/[id]">) {
  return respond(async () => {
    const { id } = await params;
    bookingStore().get(id); // An unknown booking is a 404, whatever the body says.
    return json(bookingStore().move(id, await readJson(request)));
  });
}

export function DELETE(_request: Request, { params }: RouteContext<"/api/bookings/[id]">) {
  return respond(async () => json(bookingStore().cancel((await params).id)));
}
