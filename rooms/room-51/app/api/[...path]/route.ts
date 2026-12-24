import { errorResponse } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

function unknownAddress() {
  return errorResponse(404, "There is nothing at this address.");
}

export {
  unknownAddress as DELETE,
  unknownAddress as GET,
  unknownAddress as PATCH,
  unknownAddress as POST,
  unknownAddress as PUT,
};
