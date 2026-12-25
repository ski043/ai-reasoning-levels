import { GuestError, withStore } from "@/lib/booking-store";
import { isoDate, ROOM } from "@/lib/stays";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });

async function body(request: Request) {
  const value = await request.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new GuestError(400, "Send a JSON object with the details of your stay.");
  }
  return value as Record<string, unknown>;
}

async function availability(search: URLSearchParams) {
  const { start, end, taken } = await withStore((store) => store.availability(search));
  // Snapshot occupancy under the lock, then send even very long calendars in
  // bounded chunks without holding up other guests.
  const encoder = new TextEncoder();
  let next = start;
  return new Response(
    new ReadableStream({
      pull(controller) {
        let chunk = next === start ? '{"nights":[' : "";
        const stop = Math.min(next + 512, end);
        for (; next < stop; ++next) {
          if (next > start) chunk += ",";
          chunk += JSON.stringify({ date: isoDate(next), available: !taken.has(next) });
        }
        if (next === end) chunk += "]}";
        controller.enqueue(encoder.encode(chunk));
        if (next === end) controller.close();
      },
    }),
    { headers },
  );
}

async function handle(request: Request, context: RouteContext<"/api/[...path]">) {
  try {
    const { path } = await context.params;
    const [resource, id, action] = path;
    const method = request.method;
    if (method === "GET" && path.length === 1) {
      if (resource === "room") return json(ROOM);
      if (resource === "availability") return await availability(new URL(request.url).searchParams);
      if (resource === "bookings") return json(await withStore((store) => store.list()));
    }
    if (resource === "bookings") {
      if (method === "POST" && path.length === 1) {
        const data = await body(request);
        return json(await withStore((store, now) => store.create(data, now)), 201);
      }
      if (id && path.length === 2) {
        if (method === "GET") return json(await withStore((store) => store.get(id)));
        if (method === "PATCH") {
          const data = await body(request);
          return json(await withStore((store, now) => store.move(id, data, now)));
        }
        if (method === "DELETE") return json(await withStore((store, now) => store.cancel(id, now)));
      }
      if (id && method === "POST" && path.length === 3 && action === "confirm") {
        return json(await withStore((store) => store.confirm(id)));
      }
    }
    return json({ error: "We couldn't find that booking service." }, 404);
  } catch (error) {
    if (error instanceof GuestError) return json({ error: error.message }, error.status);
    console.error("Reservation service failed", error);
    return json({ error: "The reservation service is temporarily unavailable. Please try again." }, 500);
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
