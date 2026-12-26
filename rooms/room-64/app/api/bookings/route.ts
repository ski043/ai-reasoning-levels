import { createBooking, listBookings, readBody } from "@/lib/reservations";

export function GET() {
  return listBookings();
}

export async function POST(request: Request) {
  return createBooking(await readBody(request));
}
