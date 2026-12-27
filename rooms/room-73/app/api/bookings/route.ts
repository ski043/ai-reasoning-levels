import { readJson, respond } from "@/lib/booking/http";
import { createBooking, listBookings } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => ({ bookings: listBookings() }));
}

export function POST(request: Request) {
  return respond(async () => createBooking(await readJson(request)), 201);
}
