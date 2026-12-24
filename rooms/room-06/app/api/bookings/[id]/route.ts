import { answer, bookings, readJson, reply } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

type Context = RouteContext<"/api/bookings/[id]">;

export function GET(_request: Request, { params }: Context) {
  return answer(async () => reply(bookings().get((await params).id)));
}

export function PATCH(request: Request, { params }: Context) {
  return answer(async () => {
    const { id } = await params;
    const store = bookings();
    store.get(id); // An unknown booking is a 404 even when the body is broken too.
    return reply(store.move(id, await readJson(request)));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return answer(async () => reply(bookings().cancel((await params).id)));
}
