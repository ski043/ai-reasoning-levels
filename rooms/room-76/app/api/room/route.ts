import { json, otherMethods, respond } from '@/lib/booking/http';
import { withLedger } from '@/lib/booking/ledger';
import { ROOM } from '@/lib/booking/room';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET() {
  // Goes through the ledger like every request: it settles holds and, on the very
  // first visit, creates the data folder.
  return respond(() => json(withLedger(() => ROOM)));
}

const { refuse, options } = otherMethods('GET, HEAD, OPTIONS');
export { options as OPTIONS, refuse as POST, refuse as PUT, refuse as PATCH, refuse as DELETE };
