/** An error with an HTTP status and a message people can understand. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export const codeOf = (e: unknown) => (e as NodeJS.ErrnoException | undefined)?.code;
/** SQLite has its own number for a full disk. */
const SQLITE_FULL = 13;
export const isDiskFull = (e: unknown) =>
  codeOf(e) === 'ENOSPC' || codeOf(e) === 'EDQUOT' || (codeOf(e) === 'ERR_SQLITE_ERROR' && (e as { errcode?: number }).errcode === SQLITE_FULL);
export const isMissing = (e: unknown) => codeOf(e) === 'ENOENT';
export const isAbort = (e: unknown) => (e as Error | undefined)?.name === 'AbortError';

/** The computer has run out of something; the file or request is not to blame. */
export const isShortage = (e: unknown) => isDiskFull(e) || ['EAGAIN', 'ENOMEM', 'EMFILE', 'ENFILE'].includes(codeOf(e) ?? '');

export const DISK_FULL = 'The disk is full. Free some space and try again.';
/** For the answer 507. Other parts of the server recognise it as a full disk too. */
export const diskFull = (message = DISK_FULL) => Object.assign(new HttpError(507, message), { code: 'ENOSPC' });

export function logError(what: string, e: unknown) {
  console.error(`${new Date().toISOString()} ${what}: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
}
