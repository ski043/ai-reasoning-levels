import { availability } from "@/server/bookings";
import { reply } from "@/server/http";

export function GET(request: Request) {
  return reply(() => availability(new URL(request.url).searchParams));
}
