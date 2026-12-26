import { NextResponse } from "next/server";
import { ApiError } from "./booking-db";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export function jsonOk(data: unknown, status: number = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export function jsonError(status: number, message: string): NextResponse {
  return NextResponse.json(
    { error: message },
    { status, headers: NO_STORE_HEADERS }
  );
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return jsonError(err.status, err.message);
  }
  console.error("[Suite 57 API Error]", err);
  return jsonError(500, "An unexpected server error occurred.");
}

export async function readJsonObject(
  req: Request
): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }
  return raw as Record<string, unknown>;
}
