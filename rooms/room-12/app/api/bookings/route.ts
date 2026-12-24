import { json, readJson, respond } from "@/lib/booking/http";
import { createBooking, listBookings } from "@/lib/booking/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => json({ bookings: listBookings() }));
}

export function POST(request: Request) {
  return respond(async () => json(createBooking(await readJson(request)), 201));
}
