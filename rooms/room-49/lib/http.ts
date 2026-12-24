import { NextResponse } from "next/server";
import { ApiError } from "./booking-service";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

export function jsonResponse(data: unknown, status: number = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return jsonResponse({ error: err.message }, err.status);
  }
  console.error("Unexpected API error:", err);
  return jsonResponse({ error: "An unexpected server error occurred." }, 500);
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new ApiError(400, "Could not read request body.");
  }

  if (!text || text.trim().length === 0) {
    throw new ApiError(400, "Request body must be valid JSON.");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
}
