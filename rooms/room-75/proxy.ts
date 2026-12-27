import { NextResponse, type NextRequest } from "next/server";

export const config = { matcher: "/api/:path*" };

/**
 * A booking number with a broken percent escape would otherwise crash inside
 * the router with a plain-text 500, before any handler could answer.
 */
export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return NextResponse.json({ error: "There is nothing at this address." }, { status: 404 });
  }
}
