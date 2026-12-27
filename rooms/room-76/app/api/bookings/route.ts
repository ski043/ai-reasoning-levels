import { json, otherMethods, readBody, respond } from '@/lib/booking/http';
import { withLedger } from '@/lib/booking/ledger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET() {
  return respond(() => json({ bookings: withLedger((ledger) => ledger.list()) }));
}

export function POST(request: Request) {
  return respond(async () => {
    const body = await readBody(request);
    const booking = withLedger((ledger) => ledger.create(body));
    return json(booking, 201, { Location: `/api/bookings/${booking.id}` });
  });
}

const { refuse, options } = otherMethods('GET, HEAD, POST, OPTIONS');
export { options as OPTIONS, refuse as PUT, refuse as PATCH, refuse as DELETE };
