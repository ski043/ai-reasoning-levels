import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { confirmBooking } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_req: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = confirmBooking(id);
    return jsonOk(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}
