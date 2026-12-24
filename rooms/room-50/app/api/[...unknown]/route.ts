import { json } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

/** Any other address under /api still gets an answer in the hotel's error format. */
function notFound() {
  return json({ error: "There is nothing at this address." }, 404);
}

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
