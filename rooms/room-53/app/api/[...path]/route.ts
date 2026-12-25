import { json } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

// Anything else under /api gets the same error shape as the rest of the API.
function notFound() {
  return json({ error: "There is nothing at that address." }, 404);
}

export {
  notFound as GET,
  notFound as POST,
  notFound as PUT,
  notFound as PATCH,
  notFound as DELETE,
};
