import { readJsonBody, refuseMethods, respond } from "@/lib/booking/http";
import { bookingSystem, changeBookings } from "@/lib/booking/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return respond(200, () => ({ bookings: bookingSystem().list() }));
}

export function POST(request: Request) {
  return respond(201, async () => {
    const body = await readJsonBody(request);
    return changeBookings((bookings) => bookings.create(body));
  });
}

export const { PUT, PATCH, DELETE, OPTIONS } = refuseMethods(["GET", "HEAD", "POST"]);
