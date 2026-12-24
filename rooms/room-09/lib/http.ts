import type { Result } from "./booking";

export function respond(run: () => Result): Response {
  try {
    const { status, body } = run();
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Something went wrong at the bottom of the sea. Please try again." }, { status: 500 });
  }
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    const text = await req.text();
    if (text.length > 10_000) return undefined;
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
