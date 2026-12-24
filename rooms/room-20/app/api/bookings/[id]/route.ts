import { input, respond, type BookingContext } from "../../_http";
import { cancelBooking, getBooking, moveBooking } from "../../_reservations";

export async function GET(_request: Request, { params }: BookingContext) {
  const { id } = await params;
  return respond(() => getBooking(id));
}

export async function PATCH(request: Request, { params }: BookingContext) {
  const { id } = await params;
  return respond(async () => moveBooking(id, await input(request)));
}

export async function DELETE(_request: Request, { params }: BookingContext) {
  const { id } = await params;
  return respond(() => cancelBooking(id));
}
