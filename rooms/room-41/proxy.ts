import { NextResponse, type NextRequest } from "next/server";

export const config = { matcher: "/api/:path*" };

/** A reference such as "50%" cannot be decoded, and Next.js answers that with a bare 500 before any route runs. */
export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return NextResponse.json({ error: "There is no booking with that reference." }, { status: 404 });
  }
  return NextResponse.next();
}
