import { errorResponse, jsonResponse } from "@/lib/booking/http";
import { getAvailability } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const result = getAvailability(from, to);
    return jsonResponse(result, 200);
  } catch (err) {
    return errorResponse(err);
  }
}
