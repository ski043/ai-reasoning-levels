// The fonts people upload: DATA_DIR/fonts/<key>.ttf|otf and one database row each. The key is
// a print of the content, so a key always means the same face, in every export and preview.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { open, rename } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { run } from '../ffmpeg.ts';
import { badRequest, conflict } from '../http.ts';
import { cleanName } from '../media/ingest.ts';
import { withSpace } from '../space.ts';
import type { UserFont } from '../types.ts';
import { FontError, readSfnt } from './sfnt.ts';

export const MAX_FONT_BYTES = 30 * 1024 * 1024;
const MAX_FONTS = 200;
const CHECK = fileURLToPath(new URL('./check.ts', import.meta.url));
/** fonts drawn at once while being checked */
const PARALLEL = 2;

export interface FontStore {
  /** oldest first */
  list(): UserFont[];
  get(key: string): UserFont | null;
  /** where the font's file is */
  file(font: UserFont): string;
  /** checks and keeps a font file; the same file again gives the same font */
  add(data: Buffer, fileName: string | null): Promise<UserFont>;
  remove(key: string): boolean;
  /** remove files a crash left behind */
  sweep(): void;
}

async function sync(target: string): Promise<void> {
  const handle = await open(target, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export function createFontStore(db: DatabaseSync, dir: string): FontStore {
  db.exec('CREATE TABLE IF NOT EXISTS fonts (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, data TEXT NOT NULL)');
  const insert = db.prepare('INSERT INTO fonts (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
  const byId = db.prepare('SELECT data FROM fonts WHERE id = ?');
  const all = db.prepare('SELECT data FROM fonts ORDER BY seq');
  const drop = db.prepare('DELETE FROM fonts WHERE id = ?');

  let running = 0;
  const waiting: (() => void)[] = [];

  /** draws the file once, in a process that may crash; returns what was measured */
  async function check(file: string): Promise<{ cap: number }> {
    if (running >= PARALLEL) await new Promise<void>((r) => waiting.push(r));
    else running++;
    try {
      const r = await run(process.execPath, [CHECK, file], { timeoutMs: 60_000, maxStdout: 64 * 1024 });
      const cap = r.code === 0 ? (JSON.parse(r.stdout.toString()) as { cap?: unknown }).cap : null;
      if (typeof cap !== 'number') throw badRequest('This font cannot be drawn, so it cannot be used.');
      return { cap };
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  }

  const store: FontStore = {
    list: () => (all.all() as { data: string }[]).map((r) => JSON.parse(r.data) as UserFont),
    get(key) {
      const row = byId.get(key) as { data: string } | undefined;
      return row ? (JSON.parse(row.data) as UserFont) : null;
    },
    file: (font) => path.join(dir, `${font.key}.${font.ext}`),

    async add(data, fileName) {
      let info;
      try {
        info = readSfnt(data);
      } catch (e) {
        if (e instanceof FontError) throw badRequest(e.message);
        throw e;
      }
      const key = `custom-${createHash('sha256').update(data).digest('hex').slice(0, 16)}`;
      const known = store.get(key);
      if (known && existsSync(store.file(known))) return known;
      if (!known && store.list().length >= MAX_FONTS) throw conflict(`There are already ${MAX_FONTS} fonts. Delete one first.`);

      mkdirSync(dir, { recursive: true });
      const tmp = path.join(dir, `tmp-${randomBytes(6).toString('hex')}.${info.ext}`);
      try {
        const handle = await open(tmp, 'wx');
        try {
          await handle.writeFile(data);
          await handle.sync();
        } finally {
          await handle.close();
        }
        const { cap } = await check(tmp);
        const stem = cleanName(fileName, 'Font').replace(/\.(ttf|otf)$/i, '');
        const font: UserFont = {
          key,
          name: cleanName(info.name, stem).slice(0, 80),
          cap: Math.round(cap * 1e6) / 1e6,
          ext: info.ext,
          size: data.length,
          createdAt: new Date().toISOString(),
        };
        await rename(tmp, store.file(font));
        await sync(dir).catch(() => {});
        withSpace(() => insert.run(key, JSON.stringify(font)));
        return font;
      } finally {
        rmSync(tmp, { force: true });
      }
    },

    remove(key) {
      const font = store.get(key);
      if (!font) return false;
      withSpace(() => drop.run(key));
      rmSync(store.file(font), { force: true });
      return true;
    },

    sweep() {
      if (!existsSync(dir)) return;
      for (const name of readdirSync(dir)) {
        const key = name.slice(0, name.indexOf('.'));
        if (name.startsWith('tmp-') || !store.get(key)) rmSync(path.join(dir, name), { force: true });
      }
    },
  };
  return store;
}
