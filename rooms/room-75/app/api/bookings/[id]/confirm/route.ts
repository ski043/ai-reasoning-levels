import { confirmBooking } from "@/lib/server/bookings";
import { respond } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(() => confirmBooking(id));
}
