import { ROOM } from "@/lib/room";
import { json } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

export function GET() {
  return json({ name: ROOM.name, description: ROOM.description, pricePerNight: ROOM.pricePerNight });
}
