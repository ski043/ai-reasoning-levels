import { createBooking, listBookings } from "@/lib/booking/service";
import {
  handleApiError,
  jsonResponse,
  parseJsonBody,
} from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return jsonResponse(listBookings(), 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request);
    const booking = createBooking(body);
    return jsonResponse(booking, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
