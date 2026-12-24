import { answer } from "@/lib/http";
import { confirmBooking } from "@/lib/store";

export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return answer(async () => confirmBooking((await params).id));
}
