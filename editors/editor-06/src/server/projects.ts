// Projects and their history. A project is stored as the JSON that was sent, without id and version. A deleted one stays
// with its versions for a day, unseen by everybody.
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { itemEnd, mediaIdsOf, projectDuration } from '@shared/timing';
import { checkProject } from '@shared/validate';
import type { Clip, DeletedThings, MediaItem, Overlay, Project, ProjectInput, RestoredProject } from '@shared/types';
import type { AppContext, ProjectStore } from './context';
import { transaction } from './db';
import { HttpError, isDiskFull } from './errors';
import { KEEP_DELETED, newId } from './files';

const pack = promisify(gzip), unpack = promisify(gunzip);
const NOT_FOUND = 'This project does not exist. It may have been deleted.';
/** So many versions are all kept; of older ones the last of each hour. */
const KEEP_VERSIONS = 100;
/** So long a project that the editor made by itself waits for somebody to touch it, in ms. */
const KEEP_BLANK = 24 * 3_600_000;

/**
 * SQL for a project that the editor made by itself and nobody has touched. Whatever has been saved again, holds anything or
 * had files imported in it is none, whatever its mark says.
 */
const BLANK = `(CASE WHEN version = 1 AND clips = 0 AND duration = 0 AND json_type(data, '$.blank') IS 'true'
  THEN NOT EXISTS (SELECT 1 FROM media WHERE media.deleted_at IS NULL AND json_extract(media.item, '$.projectId') = projects.id) ELSE 0 END)`;

interface Prepared { data: string; packed: Buffer; mediaIds: string[]; name: string; width: number; height: number; fps: number; duration: number; clips: number; poster: string | null }

export interface VersionInfo { version: number; savedAt: string; name: string; clips: number; duration: number }

export class Projects implements ProjectStore {
  private readonly sql;
  /** Blank projects nobody had open at the last look, see removeBlank(). */
  private lonely = new Set<string>();

  constructor(private readonly ctx: Pick<AppContext, 'db' | 'events' | 'media' | 'storage'>) {
    const { db } = ctx;
    this.sql = {
      get: db.prepare('SELECT version, data FROM projects WHERE id = ? AND deleted_at IS NULL'),
      deleted: db.prepare('SELECT version, data FROM projects WHERE id = ? AND deleted_at IS NOT NULL'),
      all: db.prepare('SELECT id, version, data FROM projects WHERE deleted_at IS NULL ORDER BY seq'),
      overview: db.prepare(`SELECT id, name, version, width, height, fps, duration, created_at AS createdAt, updated_at AS updatedAt, poster AS posterMediaId, clips AS clipCount, ${BLANK} AS blank
        FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC, seq DESC`),
      insert: db.prepare(`INSERT INTO projects (id, version, data, name, width, height, fps, duration, clips, poster, created_at, updated_at)
        VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`),
      update: db.prepare(`UPDATE projects SET version = version + 1, data = ?3, name = ?4, width = ?5, height = ?6, fps = ?7, duration = ?8, clips = ?9, poster = ?10, updated_at = ?11
        WHERE id = ?1 AND version = ?2`),
      remove: db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL'),
      dropBlank: db.prepare(`DELETE FROM projects WHERE id = ? AND deleted_at IS NULL AND ${BLANK}`),
      dropVersions: db.prepare('DELETE FROM versions WHERE project_id = ?'),
      oldBlank: db.prepare(`SELECT id FROM projects WHERE deleted_at IS NULL AND created_at < ? AND ${BLANK}`),
      restore: db.prepare('UPDATE projects SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL'),
      recentlyDeleted: db.prepare('SELECT id, name, deleted_at AS deletedAt FROM projects WHERE deleted_at > ? ORDER BY deleted_at DESC, seq DESC'),
      forgetVersions: db.prepare('DELETE FROM versions WHERE project_id IN (SELECT id FROM projects WHERE deleted_at < ?)'),
      forget: db.prepare('DELETE FROM projects WHERE deleted_at < ?'),
      uses: db.prepare('INSERT INTO project_media (project_id, media_id) VALUES (?, ?)'),
      clearUses: db.prepare('DELETE FROM project_media WHERE project_id = ?'),
      addVersion: db.prepare('INSERT INTO versions (project_id, version, saved_at, name, clips, duration, data, media) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
      thinVersions: db.prepare(`DELETE FROM versions WHERE project_id = ?1 AND version <= ?2
        AND version NOT IN (SELECT MAX(version) FROM versions WHERE project_id = ?1 AND version <= ?2 GROUP BY substr(saved_at, 1, 13))`),
      versions: db.prepare('SELECT version, saved_at AS savedAt, name, clips, duration FROM versions WHERE project_id = ? ORDER BY version DESC'),
      version: db.prepare('SELECT data FROM versions WHERE project_id = ? AND version = ?'),
      versionMedia: db.prepare('SELECT DISTINCT value FROM versions, json_each(versions.media)'),
      unlisted: db.prepare('SELECT rowid AS row, data FROM versions WHERE media IS NULL LIMIT 1'),
      listMedia: db.prepare('UPDATE versions SET media = ? WHERE rowid = ?'),
    };
  }

  // -------------------------------------------------------------- reading

  /** The project as JSON text, which saves parsing and writing it again. */
  text(id: string): string {
    const row = this.sql.get.get(id) as { version: number; data: string } | undefined;
    if (!row) throw new HttpError(404, NOT_FOUND);
    return withIds(id, row.version, row.data);
  }
  get(id: string): Project | undefined {
    const row = this.sql.get.get(id) as { version: number; data: string } | undefined;
    return row && (JSON.parse(withIds(id, row.version, row.data)) as Project);
  }
  listText(): string {
    const rows = this.sql.all.all() as unknown as { id: string; version: number; data: string }[];
    return `{"projects":[${rows.map((r) => withIds(r.id, r.version, r.data)).join(',')}]}`;
  }
  overview() { return (this.sql.overview.all() as { id: string; blank: number }[]).map((p) => ({ ...p, blank: p.blank === 1 })); }
  exists(id: string): boolean { return this.sql.get.get(id) !== undefined; }
  /** What restore() can bring back. */
  recentlyDeleted(): DeletedThings['projects'] {
    const rows = this.sql.recentlyDeleted.all(Date.now() - KEEP_DELETED) as { id: string; name: string; deletedAt: number }[];
    return rows.map((r) => ({ ...r, deletedAt: new Date(r.deletedAt).toISOString() }));
  }

  versions(id: string): VersionInfo[] {
    this.text(id);
    return this.sql.versions.all(id) as unknown as VersionInfo[];
  }
  async versionText(id: string, version: number): Promise<string> {
    this.text(id);
    const row = this.sql.version.get(id, version) as { data: Uint8Array } | undefined;
    if (!row) throw new HttpError(404, `Version ${version} of this project is not kept.`);
    return withIds(id, version, (await unpack(row.data)).toString());
  }

  async mediaInVersions(): Promise<Set<string>> {
    // Versions from before this was written down.
    for (let v = this.unlisted(); v; v = this.unlisted()) this.sql.listMedia.run(JSON.stringify(mediaIdsOf(JSON.parse((await unpack(v.data)).toString()) as Project)), v.row);
    return new Set((this.sql.versionMedia.all() as { value: string }[]).map((r) => r.value));
  }
  private unlisted() { return this.sql.unlisted.get() as { row: number; data: Uint8Array } | undefined; }

  // -------------------------------------------------------------- writing

  async create(body: unknown, id = newId('p')): Promise<string> {
    const p = await this.prepare(body);
    const now = new Date().toISOString();
    await this.write(sizeOf(p), () => {
      this.checkMediaStillThere(p);
      this.sql.insert.run(id, p.data, p.name, p.width, p.height, p.fps, p.duration, p.clips, p.poster, now);
      this.afterWrite(id, 1, p, now);
    });
    this.ctx.events.emit('project', { id, version: 1 });
    return withIds(id, 1, p.data);
  }

  async replace(id: string, body: unknown): Promise<string> {
    const current = () => (this.sql.get.get(id) as { version: number } | undefined)?.version;
    const base = (body as { version?: unknown } | null)?.version;
    const compare = () => {
      const version = current();
      if (version === undefined) throw new HttpError(404, NOT_FOUND);
      if (!Number.isInteger(base)) throw new HttpError(400, 'The project must carry the "version" it is based on, as a whole number.');
      if (version !== base) throw new HttpError(409, `This project was changed somewhere else in the meantime (it is now at version ${version}). Load it again before saving.`);
      return version;
    };
    compare();
    const p = await this.prepare(body);
    const now = new Date().toISOString();
    const saved = await this.write(sizeOf(p), () => {
      // Another save may have been faster while this one was being packed.
      const version = compare();
      this.checkMediaStillThere(p);
      this.update(id, version, p, now);
      return version + 1;
    });
    this.ctx.events.emit('project', { id, version: saved });
    return withIds(id, saved, p.data);
  }

  /** A blank project goes for good, because nobody could miss anything in it. */
  async remove(id: string) {
    await this.write(LITTLE, () => {
      if (this.dropBlank(id)) return;
      if (!this.sql.remove.run(Date.now(), id).changes) throw new HttpError(404, NOT_FOUND);
      this.sql.clearUses.run(id);
    });
    this.ctx.events.emit('project-removed', { id });
  }
  /** Only inside a transaction. False when it is none. */
  private dropBlank(id: string): boolean {
    if (!this.sql.dropBlank.run(id).changes) return false;
    this.sql.dropVersions.run(id);
    return true;
  }

  /**
   * Removes blank projects a day after they were made, unless an editor has them open.
   * Right after a start, or when the computer has slept, no editor has said yet that it is there. So a project only goes
   * when nobody had it open at the look before either; call this again and again, minutes apart.
   */
  removeBlank(isOpen: (id: string) => boolean) {
    const old = this.sql.oldBlank.all(new Date(Date.now() - KEEP_BLANK).toISOString()) as { id: string }[], before = this.lonely;
    this.lonely = new Set(old.map((p) => p.id).filter((id) => !isOpen(id)));
    const gone = [...this.lonely].filter((id) => before.has(id));
    if (gone.length) transaction(this.ctx.db, () => gone.forEach((id) => this.dropBlank(id)));
    for (const id of gone) this.ctx.events.emit('project-removed', { id });
  }

  /**
   * Undoes a deletion: the same project with its versions. Files that were deleted after it come back too. Whatever uses a
   * file that is gone for good is left out, as a new version, because such a project could never be saved again. Then the
   * answer says what is missing.
   */
  async restore(id: string): Promise<string> {
    const row = this.sql.deleted.get(id) as { version: number; data: string } | undefined;
    if (!row) return this.text(id);
    const project = JSON.parse(row.data) as Project, ids = mediaIdsOf(project), gone = new Set<string>();
    for (const m of ids) try { if (!this.ctx.media.get(m)) this.ctx.media.restore(m); } catch { gone.add(m); }
    const kept = gone.size ? await this.prepare(without(project, gone)) : null, now = new Date().toISOString();
    const version = await this.write(kept ? sizeOf(kept) : LITTLE, () => {
      // Somebody else pressed Undo as well.
      if (!this.sql.restore.run(id).changes) return row.version;
      if (!kept) { for (const m of ids) this.sql.uses.run(id, m); return row.version; }
      this.update(id, row.version, kept, now);
      return row.version + 1;
    });
    this.ctx.events.emit('project', { id, version });
    return gone.size ? withMore(this.text(id), { leftOut: this.leftOut(project, gone) }) : this.text(id);
  }
  private leftOut(p: Project, gone: Set<string>): RestoredProject['leftOut'] {
    const files = [...gone].map((id) => this.ctx.media.goneName(id)).filter((name) => name !== undefined);
    return { items: [...p.clips, ...(p.overlays ?? []), ...p.audio].filter((i) => i.mediaId !== undefined && gone.has(i.mediaId)).length, files };
  }

  /** Forgets projects that were deleted more than a day ago. */
  collect() {
    const before = Date.now() - KEEP_DELETED;
    transaction(this.ctx.db, () => { this.sql.forgetVersions.run(before); this.sql.forget.run(before); });
  }

  /** In one transaction of about so many bytes. What people did is worth more than files they have deleted, so on a full disk those go. */
  private async write<T>(bytes: number, fn: () => T): Promise<T> {
    try { return transaction(this.ctx.db, fn); } catch (e) {
      if (!isDiskFull(e)) throw e;
      await this.ctx.storage.needForDatabase(bytes).catch(() => {});
      return transaction(this.ctx.db, fn);
    }
  }

  private update(id: string, version: number, p: Prepared, now: string) {
    this.sql.update.run(id, version, p.data, p.name, p.width, p.height, p.fps, p.duration, p.clips, p.poster, now);
    this.sql.clearUses.run(id);
    this.afterWrite(id, version + 1, p, now);
  }

  private afterWrite(id: string, version: number, p: Prepared, now: string) {
    for (const m of p.mediaIds) this.sql.uses.run(id, m);
    this.sql.addVersion.run(id, version, now, p.name, p.clips, p.duration, p.packed, JSON.stringify(p.mediaIds));
    if (version > KEEP_VERSIONS) this.sql.thinVersions.run(id, version - KEEP_VERSIONS);
  }

  private async prepare(body: unknown): Promise<Prepared> {
    const problem = checkProject(body, (id) => this.ctx.media.get(id) ?? deletedMedia(this.ctx.media.getAny(id)));
    if (problem) throw new HttpError(400, `${problem.message}.`);
    const { id: _id, version: _version, ...project } = body as Project;
    if (!project.blank) delete project.blank;
    const data = JSON.stringify(project);
    return {
      data, packed: await pack(data),
      mediaIds: mediaIdsOf(project),
      name: project.name, width: project.width, height: project.height, fps: project.fps,
      duration: projectDuration(project), clips: project.clips.length, poster: posterOf(project),
    };
  }

  private checkMediaStillThere(p: Prepared) {
    for (const id of p.mediaIds) if (!this.ctx.media.get(id)) throw new HttpError(400, `The project uses media that does not exist (${id}).`);
  }
}

/** What SQLite writes at least for any change, and for a project: its text and a version, first into its log and then into the table. */
const LITTLE = 256 * 1024;
const sizeOf = (p: Prepared) => LITTLE + 2 * (Buffer.byteLength(p.data) + p.packed.length);

const deletedMedia = (item: MediaItem | undefined) => item && { ...item, deleted: true };

function without(p: Project, gone: Set<string>): Project {
  const stays = (i: { mediaId?: string }) => i.mediaId === undefined || !gone.has(i.mediaId);
  return { ...p, clips: p.clips.filter(stays), audio: p.audio.filter(stays), ...(p.overlays ? { overlays: p.overlays.filter(stays) } : {}) };
}

/** More fields at the end of a JSON object. */
const withMore = (json: string, more: object) => `${json.slice(0, -1)},${JSON.stringify(more).slice(1)}`;
const withIds = (id: string, version: number, data: string) => `{"id":${JSON.stringify(id)},"version":${version},${data.slice(1)}`;

/** The first thing one sees in the video. */
function posterOf(p: ProjectInput): string | null {
  const first = (list: (Clip | Overlay)[]) => list.filter((c) => c.mediaId && itemEnd(c) > 0).sort((a, b) => a.start - b.start)[0]?.mediaId;
  return first(p.clips) ?? first(p.overlays ?? []) ?? null;
}
