import { createBooking, listBookings } from "@/lib/bookings";
import { jsonBody, respond } from "@/lib/http";

export const dynamic = "force-dynamic";
export const GET = () => respond(() => ({ bookings: listBookings() }));
export const POST = (request: Request) => respond(async () => createBooking(await jsonBody(request)), 201);
