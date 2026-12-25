// Anything else under /api gets the same error shape as the rest of the API.
import { json } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

function missing() {
  return json({ error: "There is no such page at this front desk." }, 404);
}

export { missing as GET, missing as POST, missing as PUT, missing as PATCH, missing as DELETE };
