import { ApiError, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

const notFound = () =>
  respond(() => {
    throw new ApiError(404, "This address does not exist.");
  });

export { notFound as DELETE, notFound as GET, notFound as PATCH, notFound as POST, notFound as PUT };
