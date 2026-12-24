import { NextResponse, type NextRequest } from "next/server";

// A badly encoded address such as /api/bookings/% would otherwise fail before
// any route runs, with a plain 500.
export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return NextResponse.json({ error: "There is nothing at this address." }, { status: 404 });
  }
}

export const config = { matcher: "/api/:path*" };
