import { json } from "@/lib/server/http";

/** Unknown API addresses answer in the same JSON shape as everything else. */
function notFound() {
  return json({ error: "There is nothing at this address." }, 404);
}

export const dynamic = "force-dynamic";
export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
