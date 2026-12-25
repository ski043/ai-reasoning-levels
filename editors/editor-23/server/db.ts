// The database: one SQLite file in DATA_DIR. Every write is durable when the call returns
// (WAL with synchronous=FULL), so nothing that was confirmed to a client is ever lost.
//
// Nothing a person made is destroyed by one request: a deleted project waits in "recently
// deleted", and states that are saved over are kept in the project's version history.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { projectDuration } from '../shared/timeline.ts';
import { referencedFonts, referencedMedia } from './projects.ts';
import { isDiskFull } from './space.ts';
import type { ProjectData } from '../shared/types.ts';

export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS media (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  return db;
}

export interface ProjectRow {
  id: string;
  version: number;
  data: ProjectData;
  createdAt: string;
  updatedAt: string;
}

export interface DeletedRow extends ProjectRow {
  deletedAt: string;
}

/** why a state was put aside */
export const VERSION_REASONS = ['auto', 'before-removal', 'other-window', 'before-restore', 'set-aside', 'recovered', 'named'] as const;
export type VersionReason = (typeof VERSION_REASONS)[number];

export interface VersionSummary {
  name: string;
  width: number;
  height: number;
  duration: number;
  clips: number;
  sounds: number;
  titles: number;
  captions: number;
  /** media id of the first picture */
  thumbnail: string | null;
  /** how much the save that replaced this state took away (see removedBy) */
  removed?: number;
}

export interface VersionInfo {
  id: number;
  savedAt: string;
  reason: VersionReason;
  label: string | null;
  summary: VersionSummary;
}

export interface ProjectRepo {
  /** `by` names the editor window that saves, so that another one saving on top is noticed */
  insert(id: string, data: ProjectData, by?: string | null): ProjectRow;
  get(id: string): ProjectRow | null;
  /** oldest first */
  list(): ProjectRow[];
  /** writes only when the stored version is `version`; returns the new row, or null */
  update(id: string, version: number, data: ProjectData, by?: string | null): ProjectRow | null;
  /** moves the project to "recently deleted" */
  remove(id: string): boolean;
  /** recently deleted, the latest first */
  deleted(): DeletedRow[];
  restore(id: string): ProjectRow | null;
  /** removes a recently deleted project and its history for good */
  destroy(id: string): boolean;
  /** destroys what was deleted before `before` */
  purge(before: Date): number;
  /** also of a recently deleted project */
  nameOf(id: string): { name: string; deleted: boolean } | null;
  /** the states put aside, the latest first */
  versions(id: string): VersionInfo[];
  version(id: string, version: number): (VersionInfo & { data: ProjectData }) | null;
  /**
   * Puts a state of a project (also a recently deleted one) into its history. `added` is
   * false when the history, or the project itself, holds it already; null without the project.
   */
  keepVersion(id: string, data: ProjectData, reason: VersionReason, savedAt?: string, label?: string | null): { added: boolean } | null;
  /** true when any project has a `mediaId` field, at any depth, with this value */
  usesMedia(mediaId: string): boolean;
  /** names of up to `limit` projects that use the media */
  usersOf(mediaId: string, limit: number): string[];
  /** names of up to `limit` projects whose titles or captions are set in this font */
  usersOfFont(key: string, limit: number): string[];
}

// ---------------------------------------------------------------- what is worth keeping

/** a state that nothing was saved over for this long is the end of a piece of work */
export const REST_MS = 60_000;
/** during steady editing, at most this long passes between two kept states */
export const CHECKPOINT_MS = 120_000;
/** states kept per project */
export const MAX_VERSIONS = 200;

const count = (x: unknown) => (Array.isArray(x) ? x.length : 0);
const items = (d: ProjectData) => count(d.clips) + count(d.overlays) + count(d.audio) + count(d.titles) + count(d.captions) + count(d.shapes);

function length(d: ProjectData): number {
  try {
    const t = projectDuration(d);
    return Number.isFinite(t) ? t : 0;
  } catch {
    return 0;
  }
}

/** a save that takes a good part of the video away: what was there before must stay findable */
export function bigChange(before: ProjectData, after: ProjectData): boolean {
  const lost = items(before) - items(after);
  const was = length(before), shorter = was - length(after);
  return lost >= 3 || (lost >= 1 && lost >= items(before) / 4) || shorter >= 10 || (shorter > 1 && shorter >= was / 5);
}

/** seconds of video and items (each counting as a few seconds) that `after` no longer has */
function removedBy(before: ProjectData, after: ProjectData): number {
  return Math.round(Math.max(0, length(before) - length(after)) + 3 * Math.max(0, items(before) - items(after)));
}

export function summarize(d: ProjectData): VersionSummary {
  const clips = Array.isArray(d.clips) ? d.clips : [];
  let first: (typeof clips)[number] | undefined;
  for (const c of clips) if (!first || c.start < first.start) first = c;
  return {
    name: String(d.name ?? ''),
    width: Number(d.width) || 0,
    height: Number(d.height) || 0,
    duration: length(d),
    clips: clips.length + count(d.overlays),
    sounds: count(d.audio),
    titles: count(d.titles),
    captions: count(d.captions),
    thumbnail: typeof first?.mediaId === 'string' ? first.mediaId : null,
  };
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** enough more in `a` than in `b` that letting `a` go would lose a good part of the video */
function holdsMuchMore(a: VersionSummary, b: VersionSummary): boolean {
  const gone = (['clips', 'sounds', 'titles', 'captions'] as const).some((k) => {
    const d = (a[k] || 0) - (b[k] || 0);
    return (d >= 3 && d >= a[k] / 10) || (d >= 1 && d >= a[k] / 4);
  });
  const shorter = (a.duration || 0) - (b.duration || 0);
  return gone || (shorter >= 10 && shorter >= a.duration / 10) || (shorter > 1 && shorter >= a.duration / 5);
}

type Entry = { id: number; savedAt: number; reason: VersionReason; summary?: VersionSummary };

/**
 * The states that must outlast any number of others: the longest and the fullest one there
 * is, and those that hold the most that the next kept one does not (the way back from the
 * biggest removals). `newestFirst` is what is kept now.
 */
function waysBack(newestFirst: Entry[], count: number): Set<number> {
  const unnamed = newestFirst.filter((e) => e.reason !== 'named' && e.summary);
  const size = (s: VersionSummary) => (s.clips || 0) + (s.sounds || 0) + (s.titles || 0) + (s.captions || 0);
  const most = (of: (s: VersionSummary) => number) => unnamed.reduce<Entry | undefined>((best, e) => (!best || of(e.summary!) > of(best.summary!) ? e : best), undefined);
  /** what was taken away after each (see removedBy): as noted then, or what the next one shows */
  const lost = new Map(newestFirst.map((e, i) => {
    const a = e.summary, b = newestFirst[i - 1]?.summary;
    const gone = (of: (s: VersionSummary) => number) => (a && b ? Math.max(0, of(a) - of(b)) : 0);
    return [e.id, Math.max(a?.removed || 0, gone((s) => s.duration || 0) + 3 * gone(size))];
  }));
  const biggest = unnamed
    .filter((e) => lost.get(e.id)! > 1)
    .sort((a, b) => lost.get(b.id)! - lost.get(a.id)! || a.savedAt - b.savedAt)
    .slice(0, count);
  return new Set([...biggest, most((s) => s.duration || 0), most(size)].flatMap((e) => (e ? [e.id] : [])));
}

/**
 * Which kept states to let go. Autosaved ones are thinned as they age (all of the last hour,
 * then one per ten minutes, hour and day), but not one that holds much more than what came
 * after it: that is the way back from a removal, also one made a little at a time. The others
 * mark a moment a person may want back and stay, until there are more than `max` in all; the
 * ways back from the biggest removals (see waysBack) are the last of those to go.
 */
export function thin(entries: Entry[], now: number, max = MAX_VERSIONS): number[] {
  const newestFirst = [...entries].sort((a, b) => b.savedAt - a.savedAt || b.id - a.id);
  const slots = new Set<string>();
  const kept: Entry[] = [];
  const drop = new Set<number>();
  for (const e of newestFirst) {
    const age = now - e.savedAt;
    const span = age < HOUR ? 0 : age < DAY ? 600_000 : age < 7 * DAY ? HOUR : DAY;
    const slot = `${span}:${Math.floor(e.savedAt / (span || 1))}`;
    const newer = kept[kept.length - 1]?.summary;
    const spare = e.reason === 'auto' && span > 0 && slots.has(slot) && !(e.summary && newer && holdsMuchMore(e.summary, newer));
    if (spare) drop.add(e.id);
    else {
      kept.push(e);
      if (e.reason === 'auto' && span) slots.add(slot);
    }
  }
  let extra = kept.length - max;
  if (extra <= 0) return [...drop];
  // the oldest go first: autosaves, then other markers, never a version someone named.
  // What is from the last hour goes only when nothing older can.
  const older = (e: Entry) => now - e.savedAt >= HOUR;
  const passes = [
    (e: Entry) => e.reason === 'auto' && older(e),
    (e: Entry) => e.reason !== 'named' && older(e),
    (e: Entry) => e.reason === 'auto',
    (e: Entry) => e.reason !== 'named',
  ];
  const held = waysBack(kept, Math.ceil(max / 5));
  for (const sparing of [true, false]) {
    for (const goes of passes) {
      for (let i = kept.length - 1; i >= 0 && extra > 0; i--) {
        if (drop.has(kept[i].id) || !goes(kept[i]) || (sparing && held.has(kept[i].id))) continue;
        drop.add(kept[i].id);
        extra--;
      }
    }
  }
  return [...drop];
}

// ---------------------------------------------------------------- the store

interface Raw {
  id: string;
  version: number;
  data: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  saved_by: string | null;
}

interface RawVersion {
  seq: number;
  saved_at: string;
  reason: VersionReason;
  label: string | null;
  summary: string;
  data: Uint8Array;
}

const toRow = (r: Raw): ProjectRow => ({
  id: r.id, version: r.version, data: JSON.parse(r.data), createdAt: r.created_at, updatedAt: r.updated_at,
});

const hashOf = (text: string) => createHash('sha256').update(text).digest('base64');

function toInfo(r: Omit<RawVersion, 'data'>): VersionInfo {
  return { id: r.seq, savedAt: r.saved_at, reason: r.reason, label: r.label, summary: JSON.parse(r.summary) };
}

export function createProjectRepo(db: DatabaseSync): ProjectRepo {
  // data folders from before these columns keep working
  const have = new Set((db.prepare("SELECT name FROM pragma_table_info('projects')").all() as { name: string }[]).map((c) => c.name));
  if (!have.has('deleted_at')) db.exec('ALTER TABLE projects ADD COLUMN deleted_at TEXT');
  if (!have.has('saved_by')) db.exec('ALTER TABLE projects ADD COLUMN saved_by TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_versions (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      saved_at TEXT NOT NULL,
      reason TEXT NOT NULL,
      label TEXT,
      summary TEXT NOT NULL,
      hash TEXT NOT NULL,
      data BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_versions_of ON project_versions (project_id, saved_at);
  `);

  const cols = 'id, version, data, created_at, updated_at, deleted_at, saved_by';
  const insert = db.prepare(`INSERT INTO projects (id, version, data, created_at, updated_at, saved_by) VALUES (?, 1, ?, ?, ?, ?)`);
  const get = db.prepare(`SELECT ${cols} FROM projects WHERE id = ? AND deleted_at IS NULL`);
  const any = db.prepare(`SELECT ${cols} FROM projects WHERE id = ?`);
  const list = db.prepare(`SELECT ${cols} FROM projects WHERE deleted_at IS NULL ORDER BY seq`);
  const update = db.prepare(`UPDATE projects SET data = ?, version = version + 1, updated_at = ?, saved_by = ? WHERE id = ? AND version = ? AND deleted_at IS NULL`);
  const remove = db.prepare(`UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`);
  const bin = db.prepare(`SELECT ${cols} FROM projects WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, seq DESC`);
  const restore = db.prepare(`UPDATE projects SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL`);
  const destroy = db.prepare(`DELETE FROM projects WHERE id = ? AND deleted_at IS NOT NULL`);
  const expired = db.prepare(`SELECT id FROM projects WHERE deleted_at IS NOT NULL AND deleted_at < ?`);

  const columns = 'seq, saved_at, reason, label, summary';
  const addVersion = db.prepare(`INSERT INTO project_versions (project_id, saved_at, reason, label, summary, hash, data) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const versionsOf = db.prepare(`SELECT ${columns} FROM project_versions WHERE project_id = ? ORDER BY saved_at DESC, seq DESC`);
  const oneVersion = db.prepare(`SELECT ${columns}, data FROM project_versions WHERE project_id = ? AND seq = ?`);
  const newest = db.prepare(`SELECT seq, saved_at, reason, hash FROM project_versions WHERE project_id = ? ORDER BY saved_at DESC, seq DESC LIMIT 1`);
  const holds = db.prepare(`SELECT seq, reason FROM project_versions WHERE project_id = ? AND hash = ? ORDER BY saved_at DESC, seq DESC LIMIT 1`);
  const mark = db.prepare(`UPDATE project_versions SET reason = ? WHERE seq = ? AND reason = 'auto'`);
  const noteRemoval = db.prepare(`UPDATE project_versions SET summary = json_set(summary, '$.removed', max(?, coalesce(json_extract(summary, '$.removed'), 0))) WHERE seq = ?`);
  const ages = db.prepare(`SELECT seq AS id, saved_at, reason, summary FROM project_versions WHERE project_id = ?`);
  const dropVersion = db.prepare(`DELETE FROM project_versions WHERE seq = ?`);
  const dropHistory = db.prepare(`DELETE FROM project_versions WHERE project_id = ?`);

  // only projects whose text holds the id are parsed. (Not SQLite's json_tree: it fails with
  // "malformed JSON" on deeply nested data, which would block every deletion.)
  const mentioning = db.prepare(`SELECT data FROM projects WHERE deleted_at IS NULL AND instr(data, ?) > 0 ORDER BY seq`);
  const users = (value: string, limit: number, referenced: (data: ProjectData) => Set<string>) => {
    const names: string[] = [];
    for (const row of mentioning.all(value) as { data: string }[]) {
      if (names.length >= limit) break;
      const data = JSON.parse(row.data) as ProjectData;
      if (referenced(data).has(value)) names.push(String(data.name ?? ''));
    }
    return names;
  };
  const usersOf = (mediaId: string, limit: number) => users(mediaId, limit, referencedMedia);

  /** all or nothing */
  function together<T>(task: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = task();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* SQLite has rolled back already */
      }
      throw e;
    }
  }

  function snapshot(project: string, text: string, savedAt: string, reason: VersionReason, label: string | null, next?: ProjectData): void {
    const data = JSON.parse(text) as ProjectData;
    const removed = next ? removedBy(data, next) : 0;
    addVersion.run(project, savedAt, reason, label, JSON.stringify({ ...summarize(data), ...(removed ? { removed } : {}) }), hashOf(text), deflateRawSync(text));
    const all = (ages.all(project) as { id: number; saved_at: string; reason: VersionReason; summary: string }[])
      .map((v) => ({ id: v.id, savedAt: Date.parse(v.saved_at) || 0, reason: v.reason, summary: JSON.parse(v.summary) as VersionSummary }));
    for (const id of thin(all, Date.now())) dropVersion.run(id);
  }

  /** whether the state about to be replaced goes into the history, and why */
  function reasonToKeep(row: Raw, next: ProjectData, by: string | null): VersionReason | null {
    const last = newest.get(row.id) as { seq: number; saved_at: string; hash: string } | undefined;
    const before = JSON.parse(row.data) as ProjectData;
    const removes = bigChange(before, next);
    if (last?.hash === hashOf(row.data)) {
      // there already, perhaps as a routine entry: it is now the way back, and is not thinned
      try {
        if (removes) {
          mark.run('before-removal', last.seq);
          noteRemoval.run(removedBy(before, next), last.seq);
        }
      } catch (e) {
        if (!isDiskFull(e)) throw e;
      }
      return null;
    }
    if (row.version > 1 && by !== row.saved_by) return 'other-window';
    // asked before the reasons of time: after a rest it would pass for a routine entry
    if (removes) return 'before-removal';
    if (!last) return 'auto';
    const saved = Date.parse(row.updated_at);
    return Date.now() - saved >= REST_MS || saved - Date.parse(last.saved_at) >= CHECKPOINT_MS ? 'auto' : null;
  }

  const destroyNow = (id: string) =>
    together(() => {
      const done = Number(destroy.run(id).changes) === 1;
      if (done) dropHistory.run(id);
      return done;
    });

  const repo: ProjectRepo = {
    insert(id, data, by = null) {
      const now = new Date().toISOString();
      insert.run(id, JSON.stringify(data), now, now, by);
      return { id, version: 1, data, createdAt: now, updatedAt: now };
    },
    get(id) {
      const r = get.get(id) as unknown as Raw | undefined;
      return r ? toRow(r) : null;
    },
    list: () => (list.all() as unknown as Raw[]).map(toRow),
    update(id, version, data, by = null) {
      const row = get.get(id) as unknown as Raw | undefined;
      if (!row || row.version !== version) return null;
      const text = JSON.stringify(data);
      let reason = text === row.data ? null : reasonToKeep(row, data, by);
      const write = () =>
        together(() => {
          if (reason) snapshot(id, row.data, row.updated_at, reason, null, data);
          return Number(update.run(text, new Date().toISOString(), by, id, version).changes) === 1;
        });
      let done: boolean;
      try {
        done = write();
      } catch (e) {
        // On a full disk the save matters more than a routine history entry. Replacing
        // another window's work without keeping it would not be a save worth having.
        if ((reason !== 'auto' && reason !== 'before-removal') || !isDiskFull(e)) throw e;
        reason = null;
        done = write();
      }
      return done ? this.get(id) : null;
    },
    remove: (id) => Number(remove.run(new Date().toISOString(), id).changes) === 1,
    deleted: () => (bin.all() as unknown as Raw[]).map((r) => ({ ...toRow(r), deletedAt: r.deleted_at! })),
    restore(id) {
      return Number(restore.run(id).changes) === 1 ? this.get(id) : null;
    },
    destroy: destroyNow,
    purge(before) {
      let n = 0;
      for (const { id } of expired.all(before.toISOString()) as { id: string }[]) if (destroyNow(id)) n++;
      return n;
    },
    nameOf(id) {
      const r = any.get(id) as unknown as Raw | undefined;
      return r ? { name: String((JSON.parse(r.data) as ProjectData).name ?? ''), deleted: r.deleted_at !== null } : null;
    },
    versions: (id) => (versionsOf.all(id) as unknown as RawVersion[]).map(toInfo),
    version(id, version) {
      const r = oneVersion.get(id, version) as unknown as RawVersion | undefined;
      return r ? { ...toInfo(r), data: JSON.parse(inflateRawSync(r.data).toString('utf8')) } : null;
    },
    keepVersion(id, data, reason, savedAt, label = null) {
      const row = any.get(id) as unknown as Raw | undefined;
      if (!row) return null;
      const text = JSON.stringify(data);
      // the same state is kept once. A leftover that says nothing beyond the saved project is
      // not worth an entry, but the saved state is when something is about to replace it.
      if (reason !== 'named') {
        if (reason === 'recovered' && text === row.data) return { added: false };
        const held = holds.get(id, hashOf(text)) as { seq: number } | undefined;
        if (held) {
          // a routine entry that now marks a moment is not thinned any more
          if (reason !== 'auto') mark.run(reason, held.seq);
          return { added: false };
        }
      }
      together(() => snapshot(id, text, savedAt ?? new Date().toISOString(), reason, label));
      return { added: true };
    },
    usesMedia: (mediaId) => usersOf(mediaId, 1).length > 0,
    usersOf,
    usersOfFont: (key, limit) => users(key, limit, referencedFonts),
  };
  return repo;
}
