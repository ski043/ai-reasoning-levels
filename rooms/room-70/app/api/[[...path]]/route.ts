import { notFound } from "@/lib/booking/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every address under /api that no other route answers. */
export {
  notFound as GET,
  notFound as POST,
  notFound as PUT,
  notFound as PATCH,
  notFound as DELETE,
  notFound as OPTIONS,
};
