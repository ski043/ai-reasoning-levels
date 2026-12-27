import { readRange } from "@/lib/booking/requests.ts";
import { answer, bookingDesk, wrongMethod } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return answer(() => {
    const { from, to } = readRange(new URL(request.url).searchParams);
    return { nights: bookingDesk().availability(from, to) };
  });
}

export { wrongMethod as POST, wrongMethod as PUT, wrongMethod as PATCH, wrongMethod as DELETE };
