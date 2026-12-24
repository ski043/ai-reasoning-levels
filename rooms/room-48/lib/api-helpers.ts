import { NextResponse } from "next/server";

export function jsonError(status: 400 | 404 | 409 | 500, message: string): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export async function parseJsonObject(
  request: Request,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: string }> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return { ok: false, error: "Request body must be valid JSON." };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }
  return { ok: true, body: parsed as Record<string, unknown> };
}
