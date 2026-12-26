import { createBooking, listBookings } from "@/lib/bookings";
import { readBody, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = () => respond(() => ({ bookings: listBookings() }));

export async function POST(request: Request) {
  const body = await readBody(request);
  return respond(() => createBooking(body()), 201);
}
