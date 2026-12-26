import { handleApiError, jsonOk, readJsonObject } from "@/lib/api-helpers";
import { createBooking, listBookings } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const bookings = listBookings();
    return jsonOk({ bookings }, 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const body = await readJsonObject(req);
    const booking = createBooking({
      guestName: body.guestName,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
      hold: body.hold,
      waitlist: body.waitlist,
    });
    return jsonOk(booking, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
