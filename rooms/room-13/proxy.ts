import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js answers a path that is not valid percent-encoding with a bare 500
 * before any route sees it. To a guest it is simply a booking nobody has.
 */
export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return NextResponse.json({ error: "We have no booking with that reference." }, { status: 404 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
