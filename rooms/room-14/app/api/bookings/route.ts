import { createBooking, listBookings } from "@/lib/server/bookings";
import { bodyReader, handle, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(() => json({ bookings: listBookings() }));
}

export function POST(request: Request) {
  return handle(async () => {
    const body = await bodyReader(request);
    return json(createBooking(body()), 201);
  });
}
