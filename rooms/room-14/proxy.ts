/**
 * Next answers a badly percent-encoded path (say /api/bookings/%ff) with a plain
 * text 500 before any route runs. Give it the same 404 as any unknown address.
 */
export function proxy(request: Request) {
  try {
    decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return Response.json({ error: "There is nothing at this address." }, { status: 404 });
  }
}

export const config = { matcher: "/api/:path*" };
