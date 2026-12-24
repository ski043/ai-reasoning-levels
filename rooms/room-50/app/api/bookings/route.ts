import { bookings } from "@/lib/booking";
import { answer, json, readJson } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export function GET() {
  return answer(() => json({ bookings: bookings().list() }));
}

export function POST(request: Request) {
  return answer(async () => json(bookings().create(await readJson(request)), 201));
}
