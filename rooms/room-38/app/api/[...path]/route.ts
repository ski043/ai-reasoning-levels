import { run } from "../reservations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const method = request.method;
  let body = {};
  if (method === "PATCH" || (method === "POST" && path.length === 1)) {
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input))
      return Response.json(
        { error: "Please send your reservation details as a JSON object." },
        { status: 400 },
      );
    body = input;
  }
  const { value, status } = run(method, path, new URL(request.url).searchParams, body);
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
