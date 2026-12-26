import { confirmBooking } from "@/lib/bookings";
import { respond } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = (_request: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => confirmBooking((await params).id));
