import { handle, Problem } from "../store"

export const dynamic = "force-dynamic"
const headers = { "Cache-Control": "no-store" }

async function route(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params
  const { method } = request
  const creating = method === "POST" && path.length === 1 && path[0] === "bookings"
  try {
    let body = {}
    if (creating || method === "PATCH") {
      const value = await request.json().catch(() => null)
      if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Problem(400, "Send a JSON object with the stay details.")
      body = value
    }
    const result = handle(method, path, new URL(request.url).searchParams, body)
    return Response.json(result, { status: creating ? 201 : 200, headers })
  } catch (error) {
    if (error instanceof Problem)
      return Response.json({ error: error.message }, { status: error.status, headers })
    console.error(error)
    return Response.json(
      { error: "The front desk is temporarily unavailable. Please try again." },
      { status: 500, headers },
    )
  }
}

export { route as GET, route as POST, route as PATCH, route as DELETE }
