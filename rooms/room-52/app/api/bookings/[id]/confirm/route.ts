import { handle, store } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function POST(_request: Request, { params }: Context) {
  return handle(async () => store().confirm((await params).id));
}
