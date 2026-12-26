import { jsonOk } from "@/lib/api-helpers";
import { SUITE_ROOM } from "@/lib/room-config";

export const dynamic = "force-dynamic";

export async function GET() {
  return jsonOk(SUITE_ROOM, 200);
}
