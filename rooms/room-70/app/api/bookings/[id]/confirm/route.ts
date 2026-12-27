import { refuseMethods, respond } from "@/lib/booking/http";
import { changeBookings } from "@/lib/booking/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(200, async () => {
    const { id } = await params;
    return changeBookings((bookings) => bookings.confirm(id));
  });
}

export const { GET, PUT, PATCH, DELETE, OPTIONS } = refuseMethods(["POST"]);
