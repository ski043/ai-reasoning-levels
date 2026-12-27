import { json } from "@/lib/server/http";

const missing = () => json({ error: "There is no such address at this hotel." }, 404);

export { missing as GET, missing as POST, missing as PUT, missing as PATCH, missing as DELETE };
