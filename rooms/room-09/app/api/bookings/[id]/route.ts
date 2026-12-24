import { cancel, get, move } from "@/lib/booking";
import { respond, readJson } from "@/lib/http";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return respond(() => get(id));
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await readJson(req);
  return respond(() => move(id, body));
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return respond(() => cancel(id));
}
