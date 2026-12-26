import { cancelBooking, getBooking, moveBooking } from "@/server/bookings";
import { readInput, reply } from "@/server/http";

type Context = { params: Promise<{ id: string }> };

export function GET(_: Request, { params }: Context) {
  return reply(async () => getBooking((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return reply(async () => moveBooking((await params).id, await readInput(request)));
}

export function DELETE(_: Request, { params }: Context) {
  return reply(async () => cancelBooking((await params).id));
}
