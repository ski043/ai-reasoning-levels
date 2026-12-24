import { json, readJson, respond } from "@/lib/booking/http";
import { cancelBooking, getBooking, moveBooking } from "@/lib/booking/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, context: Context) {
  return respond(async () => json(getBooking((await context.params).id)));
}

export function PATCH(request: Request, context: Context) {
  return respond(async () => {
    const { id } = await context.params;
    const body = await readJson(request).catch((error) => {
      getBooking(id); // an unknown booking is a 404, whatever was sent with it
      throw error;
    });
    return json(moveBooking(id, body));
  });
}

export function DELETE(_request: Request, context: Context) {
  return respond(async () => json(cancelBooking((await context.params).id)));
}
