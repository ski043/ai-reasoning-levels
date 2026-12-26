import { NextResponse } from "next/server";
import { ApiError } from "./booking-db";

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error("Unexpected API error:", err);
  return NextResponse.json(
    { error: "An unexpected internal error occurred." },
    { status: 500 }
  );
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
}
