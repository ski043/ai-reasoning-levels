import { json, readJson, respond, store } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => json({ bookings: store().list() }));
}

export function POST(request: Request) {
  return respond(async () => {
    const body = await readJson(request);
    return json(store().create(body), 201);
  });
}
