// A small reserve file inside DATA_DIR. On a full disk even deleting something needs a few
// bytes (a row in the database), so the reserve is given up then and made again later.
import { randomBytes } from 'node:crypto';
import { existsSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BYTES = 8 * 1024 * 1024;
let reserve: string | null = null;

export function freeBytes(dir: string): number {
  try {
    const fs = statfsSync(dir);
    return fs.bavail * fs.bsize;
  } catch {
    return Infinity;
  }
}

export function isDiskFull(error: unknown): boolean {
  const e = error as { code?: string; errcode?: number; message?: string } | null;
  if (!e) return false;
  if (e.code === 'ENOSPC' || e.code === 'EDQUOT') return true;
  if (e.code === 'ERR_SQLITE_ERROR') {
    const primary = (e.errcode ?? 0) & 0xff;
    // 13 = SQLITE_FULL; a full disk can also surface as an I/O error (10) or a file that
    // cannot be opened (14)
    return primary === 13 || ((primary === 10 || primary === 14) && !!reserve && freeBytes(path.dirname(reserve)) < BYTES);
  }
  return /no space left/i.test(e.message ?? '');
}

/** (re)creates the reserve when there is comfortably room for it */
export function replenish(): void {
  if (!reserve) return;
  try {
    if (existsSync(reserve) && statSync(reserve).size === BYTES) return;
    if (freeBytes(path.dirname(reserve)) < BYTES * 4) return;
    // random bytes: a file of zeros may take no room at all
    writeFileSync(reserve, randomBytes(BYTES));
  } catch {
    rmSync(reserve, { force: true });
  }
}

export function initReserve(dataDir: string): void {
  reserve = path.join(dataDir, 'reserve.bin');
  replenish();
}

/** runs `task`; when the disk is full, frees the reserve and tries once more */
export function withSpace<T>(task: () => T): T {
  try {
    return task();
  } catch (e) {
    if (!reserve || !isDiskFull(e) || !existsSync(reserve)) throw e;
    rmSync(reserve, { force: true });
    return task();
  }
}
