import { answer, bookings, readJson, reply } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

export function GET() {
  return answer(() => reply({ bookings: bookings().list() }));
}

export function POST(request: Request) {
  return answer(async () => reply(bookings().create(await readJson(request)), 201));
}
