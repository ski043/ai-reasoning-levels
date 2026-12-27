import { refuseMethods, respond } from "@/lib/booking/http";
import { bookingSystem } from "@/lib/booking/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  return respond(200, () => ({ nights: bookingSystem().availability(query.get("from"), query.get("to")) }));
}

export const { POST, PUT, PATCH, DELETE, OPTIONS } = refuseMethods(["GET", "HEAD"]);
