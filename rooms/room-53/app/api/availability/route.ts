import { json, respond, store } from "@/lib/booking/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return respond(() => {
    const query = new URL(request.url).searchParams;
    return json({
      nights: store().availability(query.get("from"), query.get("to")),
    });
  });
}
