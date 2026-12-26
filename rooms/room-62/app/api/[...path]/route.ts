import { transact } from "@/lib/reservations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function serve(req: Request, ctx: RouteContext<"/api/[...path]">) {
  const { path } = await ctx.params;
  let input = {};
  if (req.method === "PATCH" || (req.method === "POST" && path.length === 1)) {
    try {
      input = await req.json();
      if (!input || Array.isArray(input) || typeof input !== "object") throw new Error();
    } catch {
      return Response.json({ error: "Send the reservation details as a JSON object." }, { status: 400 });
    }
  }
  const { status, body } = transact(req.method, path, new URL(req.url).searchParams, input);
  const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
  if (body instanceof ReadableStream) return new Response(body, { status, headers });
  return Response.json(body, { status, headers });
}

export { serve as GET, serve as POST, serve as DELETE, serve as PATCH };
