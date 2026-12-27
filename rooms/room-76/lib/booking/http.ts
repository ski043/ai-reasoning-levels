// The HTTP face of the booking API: JSON in, JSON out, never cached, never a stack trace.

import { ApiError, badRequest } from './errors';

const MAX_BODY_CHARS = 1_000_000;

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

/** Run a route handler and turn anything it throws into a JSON error response. */
export async function respond(handler: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error('[booking api]', error);
    return json({ error: 'Something went wrong on our side. Please try again in a moment.' }, 500);
  }
}

/** The request body as text. Read before the transaction starts, parsed inside it. */
export async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  const text = declared > MAX_BODY_CHARS * 4 ? null : await request.text();
  if (text === null || text.length > MAX_BODY_CHARS) throw badRequest('That request is far too large.');
  return text;
}

/**
 * Handlers for what a path does not offer: `refuse` for other methods (405) and
 * `options` for OPTIONS. `allow` lists the methods the path does accept.
 */
export function otherMethods(allow: string) {
  return {
    refuse: () => json({ error: 'That is not something you can do at this address.' }, 405, { Allow: allow }),
    options: () => new Response(null, { status: 204, headers: { Allow: allow, 'Cache-Control': 'no-store' } }),
  };
}
