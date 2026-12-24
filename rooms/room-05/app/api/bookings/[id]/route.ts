import { answer, readJson } from "@/lib/http";
import { cancelBooking, getBooking, moveBooking } from "@/lib/store";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return answer(async () => getBooking((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return answer(async () => moveBooking((await params).id, await readJson(request)));
}

export function DELETE(_request: Request, { params }: Context) {
  return answer(async () => cancelBooking((await params).id));
}
