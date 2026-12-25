// Who the server answers. It has no login, so it refuses what a web page from somewhere else
// could send through the user's own browser:
//  - a Host that is an internet domain name (DNS rebinding makes such a page "same origin"),
//  - a state-changing request whose Origin is not the address it was sent to.
// Programs that send no Origin (scripts, tests, curl) are not affected.
import type { IncomingMessage } from 'node:http';
import os from 'node:os';

const bare = (name: string) => name.trim().toLowerCase().replace(/\.$/, '');
const extra = new Set([process.env.HOST ?? '', ...(process.env.ALLOWED_HOSTS ?? '').split(','), os.hostname()].map(bare).filter(Boolean));

function parse(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** names no web site can point at this computer */
function local(name: string): boolean {
  // IPv6 literal, or a name of one part ("localhost", a computer on the own network)
  if (name.startsWith('[') || !name.includes('.')) return true;
  // the URL parser has already brought every IPv4 spelling into this form
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) return true;
  return name.endsWith('.localhost') || name.endsWith('.local') || extra.has(name);
}

const DEFAULT_PORT: Record<string, string> = { 'http:': '80', 'https:': '443' };

/** why this request is refused, or null when it is fine */
export function refusal(req: IncomingMessage): string | null {
  const host = req.headers.host;
  // only HTTP/1.0 tools leave the Host out, never a browser
  const target = host === undefined || /[/?#@\\\s]/.test(host) ? null : parse(`http://${host}`);
  if (host !== undefined && (!target || !local(bare(target.hostname)))) {
    return 'The editor does not answer to this address. Open it as http://localhost, or list the name in ALLOWED_HOSTS.';
  }
  const method = req.method ?? 'GET';
  const origin = req.headers.origin;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || origin === undefined) return null;
  const from = parse(origin);
  const wanted = target && from ? target.port || DEFAULT_PORT[from.protocol] : null;
  if (!from || !target || from.hostname !== target.hostname || (from.port || DEFAULT_PORT[from.protocol]) !== wanted) {
    return 'This request came from another website and was refused.';
  }
  return null;
}
