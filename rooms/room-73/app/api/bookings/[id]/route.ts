import { readJson, respond } from "@/lib/booking/http";
import { cancelBooking, getBooking, moveBooking } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => getBooking((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => moveBooking((await params).id, await readJson(request)));
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => cancelBooking((await params).id));
}
