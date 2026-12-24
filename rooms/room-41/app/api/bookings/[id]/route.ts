import { json, readJson, respond } from "@/lib/booking/http";
import { parseStay } from "@/lib/booking/rules";
import { bookings } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => json(bookings().get((await params).id)));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    bookings().get(id);
    const stay = parseStay(await readJson(request));
    return json(bookings().move(id, stay));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => json(bookings().cancel((await params).id)));
}
