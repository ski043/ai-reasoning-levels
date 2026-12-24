import { randomUUID } from 'node:crypto';
import { checkProject, cleanProject, mediaOf } from '../shared/model/schema.ts';
import type { Project, ProjectBody, Saved, SavedKind } from '../shared/model/types.ts';
import type { Database } from './db.ts';
import { HttpError, notFound } from './errors.ts';
import type { Library } from './media/library.ts';

type SavedRow = { id: string; kind: SavedKind; name: string; doc: string; created_at: number };

const LONGEST_NAME = 120;

/** What each kind needs to be of any use. */
const USABLE: Record<SavedKind, (p: ProjectBody) => boolean> = {
  design: (p) => [p.clips, p.audio, p.titles, p.overlays, p.shapes, p.adjustments].some((list) => !!list?.length),
  caption: (p) => !!p.captions,
  look: (p) => p.adjustments?.length === 1,
};

/** Titles, caption styles and looks that are there in every project. */
export class SavedStyles {
  private db: Database;
  private library: Library;

  constructor(db: Database, library: Library) {
    this.db = db;
    this.library = library;
  }

  private read(row: SavedRow): Saved {
    return { id: row.id, kind: row.kind, name: row.name, createdAt: row.created_at, project: JSON.parse(row.doc) as ProjectBody };
  }

  private get(id: string): Saved {
    const row = this.db.get<SavedRow>('SELECT * FROM saved WHERE id = ?', id);
    if (!row) throw notFound('style');
    return this.read(row);
  }

  private nameIn(raw: unknown): string {
    const name = (raw as { name?: unknown } | null)?.name;
    if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Send a “name”.');
    return name.trim().slice(0, LONGEST_NAME);
  }

  list(): Saved[] {
    return this.db.all<SavedRow>('SELECT * FROM saved ORDER BY seq').map((row) => this.read(row));
  }

  create(raw: unknown): Saved {
    const name = this.nameIn(raw);
    const { kind, project } = raw as { kind?: unknown; project?: unknown };
    if (typeof kind !== 'string' || !Object.hasOwn(USABLE, kind)) throw new HttpError(400, '“kind” must be “design”, “caption” or “look”.');
    const id = randomUUID();
    this.db.transaction(() => {
      const problem = checkProject(project, this.library.lookup);
      if (problem) throw new HttpError(400, problem);
      const { id: _id, version: _version, ...body } = cleanProject(project as Project);
      if (!USABLE[kind as SavedKind](body)) throw new HttpError(400, 'There is nothing in it that could be saved.');
      this.db.run('INSERT INTO saved (id, kind, name, doc, created_at) VALUES (?, ?, ?, ?, ?)', id, kind, name, JSON.stringify(body), Date.now());
      for (const media of mediaOf(body)) this.db.run('INSERT INTO saved_media (saved_id, media_id) VALUES (?, ?)', id, media);
    });
    return this.get(id);
  }

  rename(id: string, raw: unknown): Saved {
    const name = this.nameIn(raw);
    this.get(id);
    this.db.run('UPDATE saved SET name = ? WHERE id = ?', name, id);
    return this.get(id);
  }

  remove(id: string): void {
    this.db.transaction(() => {
      this.get(id);
      this.db.run('DELETE FROM saved_media WHERE saved_id = ?', id);
      this.db.run('DELETE FROM saved WHERE id = ?', id);
    });
  }
}
