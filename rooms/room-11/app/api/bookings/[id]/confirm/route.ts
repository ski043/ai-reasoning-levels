import { respond } from "@/lib/booking/http";
import { confirmBooking } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(() => confirmBooking(id));
}
