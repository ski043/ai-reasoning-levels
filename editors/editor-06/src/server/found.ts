// Files on the disk that the database knows nothing about. That happens when the database got lost or is older than the
// files, as in a backup without rushes.db-wal, and these may be the only copies of what somebody has filmed. So they
// are put aside in found/ instead of being deleted, and come back by themselves when the right database does.
import { lstat, mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { isMissing, logError } from './errors';
import { FORMATS } from './export/formats';
import { exists } from './files';

/** So many days they are kept, unless the whole database is gone: then only people delete them. */
const KEEP_DAYS = 30;
const FOLDER = 'found', UNTIL = 'until-', DATED = new RegExp(`^${UNTIL}(\\d{4}-\\d\\d-\\d\\d)$`);

/**
 * `isWhole`: the folder has what counts. `id` and `made`: how this server names its folders, and what it makes in them
 * besides that. An upload gets its folder once it is complete, so one with nothing else is only the rest of a deleted item,
 * or of an export that never ended.
 */
const KINDS = [
  {
    table: 'media', isWhole: (files: string[]) => files.some((f) => f.startsWith('original.')),
    id: /^m[0-9a-f]{16}$/, made: /^(image\.(png|jpg)|poster\.jpg|frames\.png|audio\.pcm|peaks\.bin|(h264|mjpeg)\/\d+\.bin|strips\/\d+\.jpg)$/,
  },
  {
    table: 'exports', isWhole: (files: string[]) => Object.values(FORMATS).some((f) => files.includes(f.file)),
    id: /^e[0-9a-f]{16}$/, made: /^(chunk-\d+-[0-9a-f]+\.mp4|sound\.m4a|chunks\.txt|info\.txt|[\w.-]+\.tmp)$/,
  },
] as const;
type Kind = (typeof KINDS)[number];

const idsIn = (db: DatabaseSync, table: string) => new Set((db.prepare(`SELECT id FROM ${table}`).all() as { id: string }[]).map((r) => r.id));

/** The database that was lost is back, and with it everybody who needs these files. Before anything else looks into media/ and exports/. */
export async function bringKnownBack(dataDir: string, db: DatabaseSync): Promise<void> {
  const found = join(dataDir, FOLDER), folders = (await listOf(found)).filter((name) => DATED.test(name)).map((name) => join(found, name));
  const back: string[] = [];
  for (const { table, isWhole } of KINDS) {
    const known = idsIn(db, table);
    let count = 0;
    for (const folder of [found, ...folders]) {
      for (const name of await listOf(join(folder, table))) {
        const path = join(folder, table, name), home = join(dataDir, table, name);
        try {
          if (!known.has(name) || (await exists(home)) || !isWhole(await readdir(path))) continue;
          await mkdir(join(dataDir, table), { recursive: true });
          await rename(path, home);
          count++;
        } catch (e) { logError(`bringing ${path} back`, e); }
      }
      await removeEmpty(join(folder, table));
      if (folder !== found) await removeEmpty(folder);
    }
    if (count) back.push(`${count} to ${table}/`);
  }
  await removeEmpty(found);
  if (back.length) logError('starting', `The database knows files that were put aside in ${found}. They are back: ${back.join(' and ')}.`);
}

/** After that, and also before anything else. */
export async function putUnknownAside(dataDir: string, db: DatabaseSync, now = new Date()): Promise<void> {
  const isNew = ['media', 'projects', 'exports'].every((table) => !idsIn(db, table).size);
  const to = join(dataDir, FOLDER, isNew ? '' : `${UNTIL}${dayAfter(now)}`), moved: string[] = [];
  for (const kind of KINDS) {
    const { table } = kind, known = idsIn(db, table);
    let count = 0;
    for (const name of await listOf(join(dataDir, table))) {
      // Such as .DS_Store
      if (known.has(name) || name.startsWith('.')) continue;
      const path = join(dataDir, table, name);
      try {
        if (!isNew && (await isLeftover(path, name, kind))) await rm(path, { recursive: true, force: true });
        else { await moveInto(join(to, table), path, name); count++; }
      } catch (e) { logError(`putting ${path} aside`, e); }
    }
    if (count) moved.push(`${count} in ${table}/`);
  }
  if (!moved.length) return;
  const why = isNew ? 'The database is new, but there are files from before' : 'There are files that the database does not know';
  const next = isNew
    ? 'and stay there until you delete them. If you still have the database they belong to (rushes.db and rushes.db-wal), stop Rushes and put it back, and they return by themselves. Otherwise upload what you want to keep.'
    : ', and will be deleted after that day. Upload what you want to keep.';
  logError('starting', `${why}: ${moved.join(' and ')}. They are now in ${to}${isNew ? ' ' : ''}${next}`);
}

/** Nothing but what this server has made itself and nobody can miss. In doubt it is not. */
async function isLeftover(path: string, name: string, { id, made }: Kind): Promise<boolean> {
  // A link leads to somebody's own folder.
  if (!(await lstat(path)).isDirectory()) return false;
  const files = (await readdir(path, { recursive: true, withFileTypes: true })).filter((f) => !f.isDirectory() && f.name !== '.DS_Store').map((f) => relative(path, join(f.parentPath, f.name)));
  return !files.length || (id.test(name) && files.every((f) => made.test(f)));
}

/** Deletes what has been put aside for long enough. */
export async function clearFound(dataDir: string, now = new Date()): Promise<void> {
  const today = dayOf(now), folder = join(dataDir, FOLDER);
  for (const name of await listOf(folder)) if ((DATED.exec(name)?.[1] ?? today) < today) await rm(join(folder, name), { recursive: true, force: true });
}

async function moveInto(folder: string, path: string, name: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  let to = join(folder, name);
  for (let n = 2; await exists(to); n++) to = join(folder, `${name}-${n}`);
  await rename(path, to);
}

/** Does nothing when there is something in it, or no such folder. */
const removeEmpty = (folder: string) => rmdir(folder).catch(() => {});
const listOf = (folder: string) => readdir(folder).catch((e: unknown) => { if (isMissing(e)) return []; throw e; });
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const dayAfter = (d: Date) => dayOf(new Date(d.getTime() + KEEP_DAYS * 24 * 3_600_000));
