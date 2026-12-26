import { handleApiError, jsonOk, readJsonObject } from "@/lib/api-helpers";
import {
  cancelBooking,
  getBookingById,
  moveBooking,
} from "@/lib/booking-db";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_req: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = getBookingById(id);
    return jsonOk(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const booking = moveBooking(id, {
      checkIn: body.checkIn,
      checkOut: body.checkOut,
    });
    return jsonOk(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_req: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const booking = cancelBooking(id);
    return jsonOk(booking, 200);
  } catch (err) {
    return handleApiError(err);
  }
}
