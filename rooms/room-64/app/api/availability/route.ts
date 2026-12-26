import { availability } from "@/lib/reservations";

export function GET(request: Request) {
  return availability(new URL(request.url).searchParams);
}
