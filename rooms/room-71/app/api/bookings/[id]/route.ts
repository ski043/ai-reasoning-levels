import { cancelBooking, getBooking, moveBooking } from "@/lib/bookings";
import { readJson, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return respond(() => getBooking(id));
}

export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await readJson(request);
  return respond(() => moveBooking(id, body));
}

export async function DELETE(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return respond(() => cancelBooking(id));
}
