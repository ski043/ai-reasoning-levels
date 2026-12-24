import { cancelBooking, getBooking, moveBooking } from "@/lib/bookings";
import { readJson, respond } from "@/lib/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (_: Request, { params }: Context) => respond(async () => getBooking((await params).id));

export const PATCH = (request: Request, { params }: Context) =>
  respond(async () => {
    const { id } = await params;
    const body = await readJson(request).then(
      (value) => () => value,
      (error) => () => {
        throw error;
      },
    );
    return moveBooking(id, body);
  });

export const DELETE = (_: Request, { params }: Context) => respond(async () => cancelBooking((await params).id));
