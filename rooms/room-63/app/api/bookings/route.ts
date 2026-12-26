import { createBooking, listBookings } from "@/server/bookings";
import { readInput, reply } from "@/server/http";

export function GET() {
  return reply(listBookings);
}

export function POST(request: Request) {
  return reply(async () => createBooking(await readInput(request)), 201);
}
