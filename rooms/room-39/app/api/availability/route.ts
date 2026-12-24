import { respond } from "@/lib/server/bookings";

export function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return respond((store) => store.availability(searchParams));
}
