import { input, respond } from "../_http";
import { createBooking, listBookings } from "../_reservations";

export function GET() {
  return respond(listBookings);
}

export function POST(request: Request) {
  return respond(async () => createBooking(await input(request)), 201);
}
