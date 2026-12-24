import { json, respond } from "@/lib/booking/http";
import { bookings } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => json(bookings().confirm((await params).id)));
}
