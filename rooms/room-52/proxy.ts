// Next answers a badly encoded address such as /api/bookings/%ZZ with a bare
// 500 before any route runs. Catch it first and use the API's error shape.
import { NextResponse, type NextRequest } from "next/server";

export const config = { matcher: "/api/:path*" };

export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return NextResponse.json({ error: "There is no such page at this front desk." }, { status: 404 });
  }
}
