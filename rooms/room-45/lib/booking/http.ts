import { NextResponse } from "next/server";
import { ApiError } from "./service";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

export function jsonResponse(data: unknown, status: number = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: NO_STORE_HEADERS,
  });
}

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: err.message },
      { status: err.status, headers: NO_STORE_HEADERS }
    );
  }
  console.error("[Booking API Error]", err);
  return NextResponse.json(
    { error: "An unexpected server error occurred." },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
}
