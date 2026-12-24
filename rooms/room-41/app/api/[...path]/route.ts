import { json } from "@/lib/booking/http";

function notFound() {
  return json({ error: "There is nothing at this address." }, 404);
}

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
