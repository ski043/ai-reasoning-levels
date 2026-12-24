import { readJson, respond } from "@/lib/booking/http";
import { bookingStore } from "@/lib/booking/store";
import { parseNewBooking } from "@/lib/booking/validate";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => ({ bookings: bookingStore().list() }));
}

export function POST(request: Request) {
  return respond(async () => bookingStore().create(parseNewBooking(await readJson(request))), 201);
}
