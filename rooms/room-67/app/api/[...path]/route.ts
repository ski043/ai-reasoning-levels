import { notFound } from "@/lib/errors";
import { respond } from "@/lib/http";

function nothingHere() {
  return respond(() => {
    throw notFound("There is nothing at this address.");
  });
}

export {
  nothingHere as GET,
  nothingHere as POST,
  nothingHere as PUT,
  nothingHere as PATCH,
  nothingHere as DELETE,
};
