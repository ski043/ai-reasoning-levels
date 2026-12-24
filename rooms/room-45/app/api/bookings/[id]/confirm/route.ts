import { errorResponse, jsonResponse } from "@/lib/booking/http";
import { confirmBooking } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = confirmBooking(id);
    return jsonResponse(booking, 200);
  } catch (err) {
    return errorResponse(err);
  }
}
