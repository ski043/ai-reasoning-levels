import { json } from "@/lib/server/http";

/** Any address under /api that does not exist still answers in JSON. */
function unknownAddress() {
  return json({ error: "There is nothing at this address." }, 404);
}

export {
  unknownAddress as DELETE,
  unknownAddress as GET,
  unknownAddress as PATCH,
  unknownAddress as POST,
  unknownAddress as PUT,
};
