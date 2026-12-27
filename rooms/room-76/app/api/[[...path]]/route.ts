// Every other address under /api answers with a JSON 404 rather than an HTML page.

import { json } from '@/lib/booking/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function nothingHere() {
  return json({ error: 'There is nothing at this address.' }, 404);
}

export {
  nothingHere as GET,
  nothingHere as POST,
  nothingHere as PUT,
  nothingHere as PATCH,
  nothingHere as DELETE,
  nothingHere as OPTIONS,
};
