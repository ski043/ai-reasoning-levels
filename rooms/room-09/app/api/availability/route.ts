import { availability } from "@/lib/booking";
import { respond } from "@/lib/http";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return respond(() => availability(q.get("from"), q.get("to")));
}
