import { json, readJson, respond } from "@/lib/server/http";
import { bookingStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => json({ bookings: bookingStore().list() }));
}

export function POST(request: Request) {
  return respond(async () => {
    const body = await readJson(request);
    return json(bookingStore().create(body), 201);
  });
}
