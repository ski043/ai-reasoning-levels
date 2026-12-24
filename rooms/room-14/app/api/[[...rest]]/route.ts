import { json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Anything else under /api answers in the same error shape as the rest. */
function notFound() {
  return json({ error: "There is nothing at this address." }, 404);
}

export {
  notFound as GET,
  notFound as POST,
  notFound as PUT,
  notFound as PATCH,
  notFound as DELETE,
};
