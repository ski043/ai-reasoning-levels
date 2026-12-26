import { room } from "@/server/bookings";
import { reply } from "@/server/http";

export function GET() {
  return reply(() => room);
}
