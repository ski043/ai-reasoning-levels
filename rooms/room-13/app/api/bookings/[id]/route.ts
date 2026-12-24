import { readBody, respond } from "@/lib/booking/http";
import { cancelBooking, getBooking, moveBooking } from "@/lib/booking/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  return respond(() => getBooking(id));
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const body = await readBody(request);
  return respond(() => moveBooking(id, body));
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params;
  return respond(() => cancelBooking(id));
}
