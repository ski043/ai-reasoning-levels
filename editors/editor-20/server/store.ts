/** The media table. */
import fsp from 'node:fs/promises';
import { q } from './db.ts';
import { mediaDir, mediaFile } from './config.ts';
import { notFound } from './util.ts';
import type { Probe } from './probe.ts';
import type { Media, MediaInfo } from '../shared/types.ts';

export interface MediaRecordInfo extends Probe {
  file: string; // name of the original inside the media folder
  proxy?: { width: number; height: number };
  thumbs?: { interval: number; count: number; cols: number; rows: number; width: number; height: number };
  transcribed?: boolean;
}

export interface MediaRecord {
  id: string;
  name: string;
  type: Media['type'];
  info: MediaRecordInfo;
  size: number;
  created: string;
  status: Media['status'];
  progress: number;
  error: string | null;
  deleted: boolean;
}

const fromRow = (r: any): MediaRecord => ({ ...r, info: JSON.parse(r.info), deleted: !!r.deleted });

export { mediaDir, mediaFile };

export function getRecord(id: string, includeDeleted = false): MediaRecord | undefined {
  const row = q('SELECT * FROM media WHERE id = ?').get(id);
  if (!row) return undefined;
  const rec = fromRow(row);
  return rec.deleted && !includeDeleted ? undefined : rec;
}

export function requireRecord(id: string): MediaRecord {
  const rec = getRecord(id);
  if (!rec) throw notFound('This media does not exist');
  return rec;
}

export const listRecords = () => q('SELECT * FROM media WHERE deleted = 0 ORDER BY seq').all().map(fromRow);

export function insertRecord(rec: Omit<MediaRecord, 'deleted' | 'progress' | 'error'>): void {
  q('INSERT INTO media (id, name, type, info, size, created, status, progress) VALUES (?, ?, ?, ?, ?, ?, ?, 0)')
    .run(rec.id, rec.name, rec.type, JSON.stringify(rec.info), rec.size, rec.created, rec.status);
}

export function updateInfo(id: string, change: (info: MediaRecordInfo) => void): void {
  const row = q('SELECT info FROM media WHERE id = ?').get(id);
  if (!row) return;
  const info = JSON.parse(row.info);
  change(info);
  q('UPDATE media SET info = ? WHERE id = ?').run(JSON.stringify(info), id);
}

export function setStatus(id: string, status: Media['status'], progress: number, error: string | null = null): void {
  q('UPDATE media SET status = ?, progress = ?, error = ? WHERE id = ?').run(status, progress, error, id);
}

export function apiMedia(rec: MediaRecord): Media {
  const i = rec.info;
  return {
    id: rec.id,
    name: rec.name,
    type: rec.type,
    duration: i.duration,
    width: i.width,
    height: i.height,
    hasAudio: i.hasAudio,
    size: rec.size,
    createdAt: rec.created,
    status: rec.status,
    progress: Math.round(rec.progress * 1000) / 1000,
    error: rec.error,
    fps: i.fps,
  };
}

export const rendererInfo = (rec: MediaRecord): MediaInfo => ({
  id: rec.id,
  type: rec.type,
  width: rec.info.width,
  height: rec.info.height,
  duration: rec.info.duration,
  hasAudio: rec.info.hasAudio,
});

/** Media still needed by an export that has not finished. */
function neededByExport(id: string): boolean {
  const rows = q<{ snapshot: string }>("SELECT snapshot FROM exports WHERE status IN ('queued', 'running')").all();
  return rows.some((r) => r.snapshot.includes(JSON.stringify(id)));
}

/** Remove the files of deleted media once nothing needs them. */
export async function collectGarbage(): Promise<void> {
  const rows = q<{ id: string; status: string }>('SELECT id, status FROM media WHERE deleted = 1').all();
  for (const { id } of rows) {
    if (neededByExport(id) || busy.has(id)) continue;
    await fsp.rm(mediaDir(id), { recursive: true, force: true });
    q('DELETE FROM media WHERE id = ? AND deleted = 1').run(id);
    q('DELETE FROM transcripts WHERE media_id = ?').run(id);
  }
}

/** Media whose files are being written right now. */
export const busy = new Set<string>();
