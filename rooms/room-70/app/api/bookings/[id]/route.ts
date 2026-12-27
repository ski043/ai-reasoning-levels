import { readJsonBody, refuseMethods, respond } from "@/lib/booking/http";
import { bookingSystem, changeBookings } from "@/lib/booking/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Context {
  params: Promise<{ id: string }>;
}

export function GET(_request: Request, { params }: Context) {
  return respond(200, async () => bookingSystem().get((await params).id));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(200, async () => {
    const { id } = await params;
    const body = await readJsonBody(request);
    return changeBookings((bookings) => bookings.move(id, body));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(200, async () => {
    const { id } = await params;
    return changeBookings((bookings) => bookings.cancel(id));
  });
}

export const { POST, PUT, OPTIONS } = refuseMethods(["GET", "HEAD", "PATCH", "DELETE"]);
