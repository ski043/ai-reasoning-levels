import { errorResponse, jsonResponse, parseJsonBody } from "@/lib/booking/http";
import { createBooking, listBookings } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = listBookings();
    return jsonResponse(result, 200);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request);
    const booking = createBooking(body);
    return jsonResponse(booking, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
