import { ROOM } from "@/lib/hotel";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(ROOM);
}
