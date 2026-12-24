import { respond, type BookingContext } from "../../../_http";
import { confirmBooking } from "../../../_reservations";

export async function POST(_request: Request, { params }: BookingContext) {
  const { id } = await params;
  return respond(() => confirmBooking(id));
}
