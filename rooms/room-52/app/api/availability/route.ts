import { handle, store } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  return handle(() => store().availability(query.get("from"), query.get("to")));
}
