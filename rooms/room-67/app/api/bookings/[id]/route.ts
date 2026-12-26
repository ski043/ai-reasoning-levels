import { cancelBooking, getBooking, moveBooking } from "@/lib/bookings";
import { GuestError } from "@/lib/errors";
import { json, readJson, respond } from "@/lib/http";
import { parseObject, parseStay } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Context = RouteContext<"/api/bookings/[id]">;

export function GET(_request: Request, { params }: Context) {
  return respond(async () => json(getBooking((await params).id)));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    // An unknown booking is reported before a broken body, so the body is only judged inside moveBooking.
    const body = await readJson(request).catch((error: GuestError) => error);
    return json(
      moveBooking(id, () => {
        if (body instanceof GuestError) throw body;
        return parseStay(parseObject(body));
      }),
    );
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => json(cancelBooking((await params).id)));
}
