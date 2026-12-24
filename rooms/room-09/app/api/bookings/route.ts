import { create, list } from "@/lib/booking";
import { respond, readJson } from "@/lib/http";
export const dynamic = "force-dynamic";

export function GET() {
  return respond(list);
}

export async function POST(req: Request) {
  const body = await readJson(req);
  return respond(() => create(body));
}
