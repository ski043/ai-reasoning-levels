import { invalidBody, readInput, respond } from "@/lib/server/bookings";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  return respond((store) => store.get(id));
}

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const input = await readInput(request);
  if (!input) return invalidBody();
  return respond((store) => store.change(id, input));
}

export async function DELETE(_: Request, context: Context) {
  const { id } = await context.params;
  return respond((store) => store.cancel(id));
}
