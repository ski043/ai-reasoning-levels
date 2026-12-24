import { confirmBooking } from "@/lib/booking-service";
import { handleApiError, jsonResponse } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = confirmBooking(id);
    return jsonResponse(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}
