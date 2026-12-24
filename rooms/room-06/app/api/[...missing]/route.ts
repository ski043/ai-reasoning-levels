import { answer, notFound } from "@/lib/booking/server.ts";

export const dynamic = "force-dynamic";

const missing = () =>
  answer(() => {
    throw notFound("There is nothing at this address.");
  });

export { missing as DELETE, missing as GET, missing as PATCH, missing as POST, missing as PUT };
