import { json } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

const missing = () => json({ status: 404, body: { error: "There is nothing at this address." } });

export { missing as GET, missing as POST, missing as PATCH, missing as PUT, missing as DELETE };
