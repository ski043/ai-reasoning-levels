import { createBooking, listBookings } from "@/lib/booking-service";
import { handleApiError, jsonResponse, parseJsonBody } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const data = listBookings();
    return jsonResponse(data, 200);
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
