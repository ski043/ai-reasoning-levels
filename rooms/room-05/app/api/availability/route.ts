import type { NextRequest } from "next/server";
import { answer } from "@/lib/http";
import { getAvailability } from "@/lib/store";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return answer(() => ({ nights: getAvailability(query.get("from"), query.get("to")) }));
}
