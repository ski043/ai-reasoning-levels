import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { getAvailability } from "@/lib/booking-db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const nights = getAvailability(from, to);
    return jsonOk({ nights }, 200);
  } catch (err) {
    return handleApiError(err);
  }
}
