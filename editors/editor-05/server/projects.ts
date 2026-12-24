import { randomUUID } from 'node:crypto';
import { checkProject, cleanProject, mediaOf } from '../shared/model/schema.ts';
import type { Project, ProjectBody } from '../shared/model/types.ts';
import { projectDuration } from '../shared/timeline/compile.ts';
import type { Database } from './db.ts';
import { HttpError, notFound } from './errors.ts';
import type { Library } from './media/library.ts';

type ProjectRow = { id: string; version: number; name: string; doc: string; created_at: number; updated_at: number };

export interface ProjectSummary {
  id: string;
  version: number;
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  /** First video or image, for a project without a picture of its own. */
  cover: string | null;
  /** Whether the editor has saved a picture of the project. */
  drawn: boolean;
  createdAt: number;
  updatedAt: number;
}

const SNAPSHOT_EVERY = 2 * 60_000;
const KEEP_ALL = 30;
const KEEP_APART = 30 * 60_000;
const KEEP_MOST = 150;

/** Projects are stored as they were sent, so every extra field survives. */
export class Projects {
  private db: Database;
  private library: Library;

  constructor(db: Database, library: Library) {
    this.db = db;
    this.library = library;
  }

  private read(row: ProjectRow): Project {
    return { id: row.id, version: row.version, ...(JSON.parse(row.doc) as ProjectBody) };
  }

  private row(id: string): ProjectRow {
    const row = this.db.get<ProjectRow>('SELECT * FROM projects WHERE id = ?', id);
    if (!row) throw notFound('project');
    return row;
  }

  get(id: string): Project {
    return this.read(this.row(id));
  }

  /** Lets open windows notice changes without loading the whole project. */
  version(id: string): number {
    return this.row(id).version;
  }

  list(): Project[] {
    return this.db.all<ProjectRow>('SELECT * FROM projects ORDER BY seq').map((row) => this.read(row));
  }

  summaries(drawn: (id: string) => boolean): ProjectSummary[] {
    return this.db.all<ProjectRow>('SELECT * FROM projects ORDER BY updated_at DESC, seq DESC').map((row) => {
      const p = cleanProject(this.read(row));
      const first = [...p.clips].sort((a, b) => a.start - b.start)[0] ?? p.overlays?.[0];
      return {
        id: p.id, version: p.version, name: p.name, width: p.width, height: p.height, fps: p.fps, duration: projectDuration(p), cover: first?.mediaId ?? null, drawn: drawn(p.id),
        createdAt: row.created_at, updatedAt: row.updated_at,
      };
    });
  }

  /** Checks a project and splits off the fields the server owns. */
  private accept(raw: unknown): { name: string; doc: string; media: Set<string> } {
    const problem = checkProject(raw, this.library.lookup);
    if (problem) throw new HttpError(400, problem);
    const { id: _id, version: _version, ...body } = raw as Project;
    return { name: body.name, doc: JSON.stringify(body), media: mediaOf(cleanProject(body)) };
  }

  private link(id: string, media: Set<string>): void {
    this.db.run('DELETE FROM project_media WHERE project_id = ?', id);
    for (const one of media) this.db.run('INSERT INTO project_media (project_id, media_id) VALUES (?, ?)', id, one);
  }

  create(raw: unknown): Project {
    const id = randomUUID();
    const now = Date.now();
    this.db.transaction(() => {
      const { name, doc, media } = this.accept(raw);
      this.db.run('INSERT INTO projects (id, version, name, doc, created_at, updated_at) VALUES (?, 1, ?, ?, ?, ?)', id, name, doc, now, now);
      this.link(id, media);
    });
    return this.get(id);
  }

  /** `keep` puts the replaced version into the history in any case. */
  save(id: string, raw: unknown, keep = false): Project {
    this.db.transaction(() => {
      const row = this.row(id);
      const version = (raw as Project | undefined)?.version;
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new HttpError(400, 'The project must be a JSON object.');
      if (!Number.isInteger(version)) throw new HttpError(400, 'Send the “version” these changes are based on.');
      if (version !== row.version) {
        throw new HttpError(409, `This project was changed in the meantime. It is now at version ${row.version}, but these changes are based on version ${version}.`, { version: row.version });
      }
      const { name, doc, media } = this.accept(raw);
      const now = Date.now();
      if (doc !== row.doc) this.keep(row, now, keep);
      this.db.run('UPDATE projects SET version = version + 1, name = ?, doc = ?, updated_at = ? WHERE id = ?', name, doc, now, id);
      this.link(id, media);
    });
    return this.get(id);
  }

  remove(id: string): void {
    this.db.transaction(() => {
      this.row(id);
      for (const table of ['project_media', 'history']) this.db.run(`DELETE FROM ${table} WHERE project_id = ?`, id);
      this.db.run('DELETE FROM projects WHERE id = ?', id);
    });
  }

  // ---- earlier versions -----------------------------------------------------

  /** Saves the state before a change, but not for every small step. */
  private keep(row: ProjectRow, now: number, always: boolean): void {
    const last = this.db.get<{ created_at: number }>('SELECT created_at FROM history WHERE project_id = ? ORDER BY version DESC LIMIT 1', row.id);
    if (!always && last && row.updated_at - last.created_at < SNAPSHOT_EVERY && now - row.updated_at < SNAPSHOT_EVERY) return;
    this.db.run('INSERT OR REPLACE INTO history (project_id, version, doc, created_at) VALUES (?, ?, ?, ?)', row.id, row.version, row.doc, row.updated_at);
    const all = this.db.all<{ version: number; created_at: number }>('SELECT version, created_at FROM history WHERE project_id = ? ORDER BY version DESC', row.id);
    let kept = Infinity;
    all.forEach(({ version, created_at: at }, i) => {
      if (i < KEEP_ALL || (i < KEEP_MOST && kept - at >= KEEP_APART)) kept = at;
      else this.db.run('DELETE FROM history WHERE project_id = ? AND version = ?', row.id, version);
    });
  }

  history(id: string): { version: number; createdAt: number; duration: number; clips: number }[] {
    this.row(id);
    return this.db.all<{ version: number; doc: string; created_at: number }>('SELECT version, doc, created_at FROM history WHERE project_id = ? ORDER BY version DESC', id).map((r) => {
      const p = cleanProject(JSON.parse(r.doc) as ProjectBody);
      return { version: r.version, createdAt: r.created_at, duration: projectDuration(p), clips: p.clips.length + (p.overlays?.length ?? 0) };
    });
  }

  revision(id: string, version: number): Project {
    this.row(id);
    const row = this.db.get<{ version: number; doc: string }>('SELECT version, doc FROM history WHERE project_id = ? AND version = ?', id, version);
    if (!row) throw notFound('version');
    return { id, version: row.version, ...(JSON.parse(row.doc) as ProjectBody) };
  }
}
