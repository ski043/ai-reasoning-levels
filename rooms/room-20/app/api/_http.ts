import { BookingError } from "./_reservations";

export type BookingContext = { params: Promise<{ id: string }> };

export async function input(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new BookingError(400, "Send your booking details as a JSON object.");
  }
  return body as Record<string, unknown>;
}

export async function respond(operation: () => unknown, status = 200) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const result = await operation();
    if (result instanceof Response) return result;
    return Response.json(result, { status, headers });
  } catch (error) {
    if (error instanceof BookingError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Booking request failed", error);
    return Response.json(
      { error: "We couldn't process this request. Please try again." },
      { status: 500, headers },
    );
  }
}
