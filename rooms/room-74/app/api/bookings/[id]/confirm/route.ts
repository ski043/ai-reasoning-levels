import { confirmBooking } from "@/lib/server/bookings";
import { handle, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => json(confirmBooking((await params).id)));
}
