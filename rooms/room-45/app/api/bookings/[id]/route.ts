import { errorResponse, jsonResponse, parseJsonBody } from "@/lib/booking/http";
import {
  cancelBooking,
  getBookingById,
  moveBooking,
} from "@/lib/booking/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = getBookingById(id);
    return jsonResponse(booking, 200);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await parseJsonBody(request);
    const booking = moveBooking(id, body);
    return jsonResponse(booking, 200);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = cancelBooking(id);
    return jsonResponse(booking, 200);
  } catch (err) {
    return errorResponse(err);
  }
}
