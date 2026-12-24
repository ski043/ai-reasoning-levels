import { respond } from "@/lib/server/bookings";

export async function POST(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return respond((store) => store.confirm(id));
}
