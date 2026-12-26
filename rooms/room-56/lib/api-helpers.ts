import { NextResponse } from "next/server";

export class ApiError extends Error {
  public readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

export function jsonError(status: 400 | 404 | 409 | 500, message: string): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export async function parseJsonObject(request: Request): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }
  return raw as Record<string, unknown>;
}

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return jsonError(err.status, err.message);
  }
  console.error("Unhandled API error:", err);
  return jsonError(500, "An unexpected server error occurred.");
}
