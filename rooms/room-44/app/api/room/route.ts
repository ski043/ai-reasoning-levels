import { getRoomInfo } from "@/lib/booking/service";
import { handleApiError, jsonResponse } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return jsonResponse(getRoomInfo(), 200);
  } catch (err) {
    return handleApiError(err);
  }
}
