import { getAvailability } from "@/lib/booking/service";
import { handleApiError, jsonResponse } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const result = getAvailability(from, to);
    return jsonResponse(result, 200);
  } catch (err) {
    return handleApiError(err);
  }
}
