import { json, otherMethods, respond } from '@/lib/booking/http';
import { withLedger } from '@/lib/booking/ledger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET(request: Request) {
  return respond(() => {
    const query = new URL(request.url).searchParams;
    return json({ nights: withLedger((ledger) => ledger.availability(query)) });
  });
}

const { refuse, options } = otherMethods('GET, HEAD, OPTIONS');
export { options as OPTIONS, refuse as POST, refuse as PUT, refuse as PATCH, refuse as DELETE };
