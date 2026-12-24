import { type NextRequest, NextResponse } from "next/server";

/** Next.js answers an address with a broken %-code by itself, and only with a bare 500. This is kinder. */
export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
    return NextResponse.next();
  } catch {
    return Response.json({ error: "There is nothing at this address." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
}

/** Real addresses hold no %, so this never stands in the way of an ordinary request. */
export const config = { matcher: "/api/(.*%.*)" };
