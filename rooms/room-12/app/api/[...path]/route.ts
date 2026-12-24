import { json } from "@/lib/booking/http";

// Any other address under /api gets the same kind of answer as the real ones.
function notFound() {
  return json({ error: "There is nothing at this address." }, 404);
}

export { notFound as DELETE, notFound as GET, notFound as PATCH, notFound as POST, notFound as PUT };
