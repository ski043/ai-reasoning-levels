import { room } from "@/lib/room";

export function GET() {
  return Response.json(room);
}
