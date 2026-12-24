import {
  cancelBooking,
  getBookingById,
  moveBooking,
} from "@/lib/booking-service";
import { handleApiError, jsonResponse, parseJsonBody } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = getBookingById(id);
    return jsonResponse(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await parseJsonBody(request);
    const booking = moveBooking(id, body);
    return jsonResponse(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = cancelBooking(id);
    return jsonResponse(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}
