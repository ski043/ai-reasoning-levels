import { GuestError, reservations } from "@/lib/reservations";
import { room } from "@/lib/room";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function fields(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new GuestError(400, "Send the booking details as a JSON object.");
  }
  return body as Record<string, unknown>;
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function availability(params: URLSearchParams) {
  // A search has no length limit. Stream large calendars from one snapshot
  // without holding the database lock while a guest downloads the response.
  const { length, night } = (await reservations()).availability(params);
  const batch = 1024;
  if (length <= batch) {
    return json({ nights: Array.from({ length }, (_, i) => night(i)) });
  }
  let offset = 0;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const prefix = offset === 0 ? '{"nights":[' : ",";
      const count = Math.min(batch, length - offset);
      const rows = Array.from({ length: count }, (_, i) => JSON.stringify(night(offset + i)));
      offset += count;
      controller.enqueue(encoder.encode(prefix + rows.join(",") + (offset === length ? "]}" : "")));
      if (offset === length) controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function handle(request: Request, context: RouteContext<"/api/[...path]">) {
  const { path } = await context.params;
  const [resource, id, action] = path;
  const method = request.method;

  try {
    if (path.length === 1 && method === "GET") {
      if (resource === "room") return json(room);
      if (resource === "availability") return await availability(new URL(request.url).searchParams);
    }
    if (resource === "bookings") {
      const ledger = await reservations();
      if (path.length === 1) {
        if (method === "GET") return json(ledger.list());
        if (method === "POST") return json(ledger.create(await fields(request)), 201);
      }
      if (path.length === 2) {
        if (method === "GET") return json(ledger.get(id));
        if (method === "PATCH") return json(ledger.change(id, await fields(request)));
        if (method === "DELETE") return json(ledger.cancel(id));
      }
      if (path.length === 3 && method === "POST" && action === "confirm") {
        return json(ledger.confirm(id));
      }
    }
    return json({ error: "We couldn't find that booking service." }, 404);
  } catch (error) {
    if (error instanceof GuestError) return json({ error: error.message }, error.status);
    console.error("Reservation failed", error);
    return json({ error: "Could not access reservations. Please try again." }, 500);
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
