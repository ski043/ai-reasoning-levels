import { room } from "../_reservations";

export function GET() {
  return Response.json(room);
}
