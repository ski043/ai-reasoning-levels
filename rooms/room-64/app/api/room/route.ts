import { room } from "@/lib/contracts";

export function GET() {
  return Response.json(room);
}
