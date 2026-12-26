import { notFound } from "@/lib/booking/errors";
import { respond } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

function unknownAddress() {
  return respond(() => {
    throw notFound("There is nothing at this address.");
  });
}

export {
  unknownAddress as GET,
  unknownAddress as POST,
  unknownAddress as PUT,
  unknownAddress as PATCH,
  unknownAddress as DELETE,
};
