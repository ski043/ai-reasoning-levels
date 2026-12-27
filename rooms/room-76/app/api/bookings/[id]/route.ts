import { json, otherMethods, readBody, respond } from '@/lib/booking/http';
import { withLedger } from '@/lib/booking/ledger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    return json(withLedger((ledger) => ledger.get(id)));
  });
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    const body = await readBody(request);
    return json(withLedger((ledger) => ledger.move(id, body)));
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    return json(withLedger((ledger) => ledger.cancel(id)));
  });
}

const { refuse, options } = otherMethods('GET, HEAD, PATCH, DELETE, OPTIONS');
export { options as OPTIONS, refuse as POST, refuse as PUT };
