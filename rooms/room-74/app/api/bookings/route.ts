import { createBooking, listBookings } from "@/lib/server/bookings";
import { handle, json, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(() => json({ bookings: listBookings() }));
}

export function POST(request: Request) {
  return handle(async () => json(createBooking(await readJson(request)), 201));
}
