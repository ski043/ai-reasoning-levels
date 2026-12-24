import { cancelBooking, getBooking, moveBooking } from "@/lib/server/bookings";
import { bodyReader, handle, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return handle(async () => json(getBooking((await params).id)));
}

export function PATCH(request: Request, { params }: Context) {
  return handle(async () => {
    const body = await bodyReader(request);
    return json(moveBooking((await params).id, body));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return handle(async () => json(cancelBooking((await params).id)));
}
