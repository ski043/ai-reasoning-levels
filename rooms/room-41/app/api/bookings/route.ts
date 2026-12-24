import { json, readJson, respond } from "@/lib/booking/http";
import { parseNewBooking } from "@/lib/booking/rules";
import { bookings } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => json({ bookings: bookings().list() }));
}

export function POST(request: Request) {
  return respond(async () => {
    const input = parseNewBooking(await readJson(request));
    return json(bookings().create(input), 201);
  });
}
