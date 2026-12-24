import { respond } from "../_http";
import { availability } from "../_reservations";

export function GET(request: Request) {
  return respond(() => availability(new URL(request.url).searchParams));
}
