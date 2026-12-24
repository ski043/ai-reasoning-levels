import { getAvailability } from "@/lib/booking-service";
import { handleApiError, jsonResponse } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const data = getAvailability(from, to);
    return jsonResponse(data, 200);
  } catch (err) {
    return handleApiError(err);
  }
}
