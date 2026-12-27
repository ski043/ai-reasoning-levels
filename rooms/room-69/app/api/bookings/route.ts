import { answer, bookingDesk, readJson, wrongMethod } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

export function GET() {
  return answer(() => ({ bookings: bookingDesk().list() }));
}

export function POST(request: Request) {
  return answer(async () => bookingDesk().create(await readJson(request)), 201);
}

export { wrongMethod as PUT, wrongMethod as PATCH, wrongMethod as DELETE };
