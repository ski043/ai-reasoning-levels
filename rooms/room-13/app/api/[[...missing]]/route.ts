import { errorResponse } from "@/lib/booking/http";

// Unknown API addresses answer in the same JSON shape as every other error.
function notFound() {
  return errorResponse(404, "There is nothing at this address.");
}

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
