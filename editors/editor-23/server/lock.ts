// One server per data folder: a second one would remove the first one's uploads and render
// its exports again. The lock is SQLite's own file lock, so it ends with the process however
// the process ends (kill -9 included) and can never be left behind.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

let held: DatabaseSync | null = null;

/** false when another running server has this folder */
export function lockDataDir(dataDir: string): boolean {
  const db = new DatabaseSync(path.join(dataDir, 'lock.sqlite'));
  try {
    // a server that is just stopping gets a moment to let go
    db.exec('PRAGMA busy_timeout = 3000; PRAGMA locking_mode = EXCLUSIVE;');
    // in exclusive locking mode the lock of this transaction is kept until the connection closes
    db.exec('BEGIN EXCLUSIVE; COMMIT;');
  } catch (e) {
    db.close();
    if (/locked|busy/i.test((e as Error).message)) return false;
    // a folder where locks do not work (or a full disk) must not keep the editor from starting
    console.warn(`could not lock the data folder: ${(e as Error).message}`);
    return true;
  }
  held = db; // keeps the connection, and with it the lock, alive
  return true;
}

export function unlockDataDir(): void {
  held?.close();
  held = null;
}
