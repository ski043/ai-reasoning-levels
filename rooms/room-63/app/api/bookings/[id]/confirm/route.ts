import { confirmBooking } from "@/server/bookings";
import { reply } from "@/server/http";

export function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return reply(async () => confirmBooking((await params).id));
}
