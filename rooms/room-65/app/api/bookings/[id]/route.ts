import { cancelBooking, getBooking, moveBooking } from "@/lib/bookings";
import { readJsonObject, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (_request: Request, { params }: Context) =>
  respond(async () => getBooking((await params).id));

export const PATCH = (request: Request, { params }: Context) =>
  respond(async () => {
    const { id } = await params;
    getBooking(id); // An unknown booking is a 404, whatever the body looks like.
    return moveBooking(id, await readJsonObject(request));
  });

export const DELETE = (_request: Request, { params }: Context) =>
  respond(async () => cancelBooking((await params).id));
