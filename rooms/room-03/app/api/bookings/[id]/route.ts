import { cancelBooking, getBooking, moveBooking } from "@/lib/bookings";
import { jsonBody, respond } from "@/lib/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = (_: Request, { params }: Ctx) => respond(async () => getBooking((await params).id));
export const PATCH = (request: Request, { params }: Ctx) =>
  respond(async () => {
    const [{ id }, body] = await Promise.all([params, jsonBody(request)]);
    return moveBooking(id, body);
  });
export const DELETE = (_: Request, { params }: Ctx) => respond(async () => cancelBooking((await params).id));
