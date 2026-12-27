import { respond } from "@/lib/booking/http";
import { confirmBooking } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => confirmBooking((await params).id));
}
