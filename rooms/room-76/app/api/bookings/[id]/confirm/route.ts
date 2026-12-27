import { json, otherMethods, respond } from '@/lib/booking/http';
import { withLedger } from '@/lib/booking/ledger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = await params;
    return json(withLedger((ledger) => ledger.confirm(id)));
  });
}

const { refuse, options } = otherMethods('POST, OPTIONS');
export { options as OPTIONS, refuse as GET, refuse as PUT, refuse as PATCH, refuse as DELETE };
