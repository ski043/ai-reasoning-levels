import { createBooking, listBookings } from "@/lib/bookings";
import { jsonBody, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(listBookings);
}

export async function POST(request: Request) {
  const body = await jsonBody(request);
  return respond(() => createBooking(body()), 201);
}
