// A path with broken percent-encoding (/api/bookings/%ZZ) makes Next fail before any
// route handler runs, with "500 Internal Server Error" in plain text. Answer it here as
// what it is: an address with nothing behind it.
//
// The matcher only lets paths containing "%" through, so ordinary requests never come
// near this file.

import { NextResponse, type NextRequest } from 'next/server';
import { json } from '@/lib/booking/http';

export function proxy(request: NextRequest) {
  try {
    decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return json({ error: 'There is nothing at this address.' }, 404);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/api/:path(.*%.*)'] };
