import { json } from "@/lib/booking/http";

// Unknown API addresses answer in the same shape as every other error.
const notFound = () => json({ error: "There is nothing at this address." }, 404);

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
