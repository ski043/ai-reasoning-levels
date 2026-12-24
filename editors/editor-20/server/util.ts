import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const newId = () => randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');

/** An error whose message is meant for the person using the app. */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const bad = (message: string) => new HttpError(400, message);
export const notFound = (message = 'Not found') => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);

/** Flush a file and its folder to disk, so that it survives a crash. */
export async function syncPath(file: string): Promise<void> {
  for (const p of [file, path.dirname(file)]) {
    let handle: fsp.FileHandle | undefined;
    try {
      handle = await fsp.open(p, 'r');
      await handle.sync();
    } catch {
      /* not every file system allows syncing a folder */
    } finally {
      await handle?.close();
    }
  }
}

/** Move a finished temporary file into place in one step. */
export async function commitFile(tmp: string, final: string): Promise<void> {
  await syncPath(tmp);
  await fsp.rename(tmp, final);
  await syncPath(final);
}

export const exists = (p: string) => fs.existsSync(p);

export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.${newId()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(value));
  await commitFile(tmp, file);
}

export function semaphore(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next(); // the slot passes straight to the next in line
      else active--;
    }
  };
}

/** Share one running promise between callers asking for the same thing. */
export function once() {
  const running = new Map<string, Promise<unknown>>();
  return function <T>(key: string, fn: () => Promise<T>): Promise<T> {
    let p = running.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fn().finally(() => running.delete(key));
      running.set(key, p);
    }
    return p;
  };
}
