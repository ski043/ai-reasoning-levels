import { createBooking, listBookings } from "@/lib/bookings";
import { readJson, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(listBookings);
}

export async function POST(request: Request) {
  const body = await readJson(request);
  return respond(() => createBooking(body), 201);
}
