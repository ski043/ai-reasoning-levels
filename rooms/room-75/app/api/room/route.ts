import { ROOM } from "@/lib/room-info";
import { json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET() {
  return json({ name: ROOM.name, description: ROOM.description, pricePerNight: ROOM.pricePerNight });
}
