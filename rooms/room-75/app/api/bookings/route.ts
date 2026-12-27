import { createBooking, listBookings } from "@/lib/server/bookings";
import { readJson, respond } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => ({ bookings: listBookings() }));
}

export function POST(request: Request) {
  return respond(async () => createBooking(await readJson(request)), 201);
}
