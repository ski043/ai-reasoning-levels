import { Refusal } from "@/lib/booking/refusal.ts";
import { answer } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

function notFound() {
  return answer(() => {
    throw new Refusal(404, "There is nothing at this address.");
  });
}

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
