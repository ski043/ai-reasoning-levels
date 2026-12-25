import { json, respond, store } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function POST(_request: Request, { params }: Context) {
  return respond(async () => json(store().confirm((await params).id)));
}
