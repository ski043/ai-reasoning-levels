import { createBooking, listBookings } from "@/lib/bookings";
import { json, readJson, respond } from "@/lib/http";
import { parseNewBooking } from "@/lib/validation";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => json({ bookings: listBookings() }));
}

export function POST(request: Request) {
  return respond(async () => json(createBooking(parseNewBooking(await readJson(request))), 201));
}
