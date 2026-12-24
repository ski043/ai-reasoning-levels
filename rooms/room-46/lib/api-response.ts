import { NextResponse } from "next/server";
import { ApiError } from "./booking-db";

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof SyntaxError) {
    return NextResponse.json(
      { error: "Invalid JSON in request body." },
      { status: 400 }
    );
  }
  console.error("Unhandled API error:", err);
  return NextResponse.json(
    { error: "Internal server error." },
    { status: 500 }
  );
}
