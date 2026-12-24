import { answer, readJson } from "@/lib/http";
import { createBooking, listBookings } from "@/lib/store";

export const dynamic = "force-dynamic";

export function GET() {
  return answer(() => ({ bookings: listBookings() }));
}

export function POST(request: Request) {
  return answer(async () => createBooking(await readJson(request)), 201);
}
