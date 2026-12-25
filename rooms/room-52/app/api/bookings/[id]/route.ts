import { handle, readBody, store } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return handle(async () => store().get((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return handle(async () => {
    const { id } = await params;
    const body = await readBody(request);
    return store().move(id, body);
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return handle(async () => store().cancel((await params).id));
}
