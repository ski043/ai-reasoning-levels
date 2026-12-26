import { booking, readBody } from "@/lib/reservations";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Context) {
  return booking((await params).id, "read");
}

export async function PATCH(request: Request, { params }: Context) {
  return booking((await params).id, "move", await readBody(request));
}

export async function DELETE(_: Request, { params }: Context) {
  return booking((await params).id, "cancel");
}
