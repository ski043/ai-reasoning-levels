import { respond, roomResult } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(roomResult);
}
