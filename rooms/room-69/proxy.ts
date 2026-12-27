/** Next.js answers an address that cannot be decoded, such as /api/bookings/%ZZ, with a bare server error. */
import { NextResponse, type NextRequest } from "next/server";

export function proxy({ nextUrl }: NextRequest) {
  try {
    decodeURIComponent(nextUrl.pathname);
    return NextResponse.next();
  } catch {
    return Response.json({ error: "There is nothing at this address." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
}

export const config = { matcher: "/api/(.*%.*)" }; // only where there is something to decode
