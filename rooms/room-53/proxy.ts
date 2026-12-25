// Two things that have to happen before the API routes run.

import { NextResponse, type NextRequest } from "next/server";
import { frameKey } from "./lib/booking/frame-key.ts";

const SANDBOX_CORS = {
  "Access-Control-Allow-Origin": "null",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Expose-Headers": "Date",
};

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  // A broken percent-escape (say /api/bookings/%ZZ) makes Next fail with a
  // plain-text 500 before any route handler runs. Answer it properly here.
  try {
    decodeURIComponent(pathname);
  } catch {
    const error = pathname.startsWith("/api/bookings/")
      ? "We could not find a booking with that reference."
      : "There is nothing at that address.";
    return NextResponse.json({ error }, { status: 404 });
  }

  // Our own page, sandboxed by whoever frames it (see lib/booking/frame-key.ts).
  if (request.headers.get("origin") === "null" && searchParams.get("frame") === frameKey()) {
    if (request.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: SANDBOX_CORS });
    const response = NextResponse.next();
    for (const [name, value] of Object.entries(SANDBOX_CORS)) response.headers.set(name, value);
    return response;
  }
}

export const config = { matcher: "/api/:path*" };
