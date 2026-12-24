import { NextResponse } from "next/server";
import { ApiError } from "./service";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export function jsonResponse(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return jsonResponse({ error: err.message }, err.status);
  }
  console.error("Unexpected API error:", err);
  return jsonResponse(
    { error: "An unexpected server error occurred. Please try again." },
    500
  );
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
}
