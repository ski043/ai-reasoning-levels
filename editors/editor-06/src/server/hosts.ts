// The names this server answers to. A web page can point its own name at this computer once it has been loaded (DNS
// rebinding). To the browser it is then the same site as this server, and only the name in the request tells them apart.
import { isIP } from 'node:net';
import { hostname } from 'node:os';

/** Without the port and the dot that may end a full name. */
const nameIn = (host: string) => host.trim().toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '');

/** Endings that belong to private networks: nobody can buy such a name for a website. */
const PRIVATE = /\.(localhost|local|localdomain|lan|home|home\.arpa|internal|test)$/;

/** From a list with commas. `*` allows every name. */
export const readHosts = (list: string | undefined): string[] => (list ?? '').split(',').map(nameIn).filter(Boolean);

/** `host`: the header of a request. Browsers always send it, so whoever does not is no web page. */
export function isOwnHost(host: string | undefined, allowed: readonly string[]): boolean {
  if (!host || allowed.includes('*')) return true;
  const name = nameIn(host), address = /^\[(.*)\]$/.exec(name)?.[1] ?? name;
  return isIP(address) > 0 || !name.includes('.') || PRIVATE.test(name) || name === nameIn(hostname()) || allowed.includes(name);
}
