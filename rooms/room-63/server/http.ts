import { BookingError } from "./bookings";

const headers = { "Cache-Control": "no-store" };

export async function readInput(request: Request): Promise<Record<string, unknown>> {
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new BookingError(400, "Please send your booking details as a JSON object.");
  }
  return input;
}

export async function reply(operation: () => unknown, status = 200) {
  try {
    return Response.json(await operation(), { status, headers });
  } catch (error) {
    if (error instanceof BookingError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Booking service error", error);
    return Response.json(
      { error: "The booking service is temporarily unavailable. Please try again." },
      { status: 500, headers },
    );
  }
}
