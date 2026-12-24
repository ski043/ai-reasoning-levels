import { json, respond } from "@/lib/booking/http";
import { confirmBooking } from "@/lib/booking/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function POST(_request: Request, context: Context) {
  return respond(async () => json(confirmBooking((await context.params).id)));
}
