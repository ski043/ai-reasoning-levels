import { BookingError } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";

const notFound = () =>
  respond(() => {
    throw new BookingError(404, "There is nothing at this address.");
  });

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
