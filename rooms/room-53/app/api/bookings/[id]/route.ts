import { json, readJson, respond, store } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => json(store().get((await params).id)));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    // An unknown booking is a 404 even if the body is also unreadable.
    store().get(id);
    const body = await readJson(request);
    return json(store().move(id, body));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => json(store().cancel((await params).id)));
}
