import { cancelBooking, getBooking, moveBooking } from "@/lib/server/bookings";
import { readJson, respond } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  return respond(() => getBooking(id));
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return respond(async () => moveBooking(id, await readJson(request)));
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params;
  return respond(() => cancelBooking(id));
}
