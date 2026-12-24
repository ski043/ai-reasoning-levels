import { readBody, respond } from "@/lib/booking/http";
import { createBooking, listBookings } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(listBookings);
}

export async function POST(request: Request) {
  const body = await readBody(request);
  return respond(() => createBooking(body));
}
