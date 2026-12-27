import { ROOM } from "@/lib/booking/room.ts";
import { answer, wrongMethod } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

export function GET() {
  return answer(() => ROOM);
}

export { wrongMethod as POST, wrongMethod as PUT, wrongMethod as PATCH, wrongMethod as DELETE };
