import { confirm } from "@/lib/booking";
import { respond } from "@/lib/http";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(() => confirm(id));
}
