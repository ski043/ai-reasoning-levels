import { cancelBooking, getBooking, moveBooking } from "@/lib/server/bookings";
import { handle, json, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return handle(async () => json(getBooking((await params).id)));
}

export function PATCH(request: Request, { params }: Context) {
  return handle(async () => {
    const { id } = await params;
    getBooking(id); // an unknown booking is a 404, whatever the body says
    return json(moveBooking(id, await readJson(request)));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return handle(async () => json(cancelBooking((await params).id)));
}
