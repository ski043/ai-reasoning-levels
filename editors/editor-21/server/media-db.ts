// Media records.

import path from 'node:path';
import type { MediaInfo, MediaMap } from '../shared/evaluate.ts';
import type { MediaItem } from '../shared/model.ts';
import { MEDIA_DIR } from './config.ts';
import { db } from './db.ts';
import type { VideoInfo } from './probe.ts';

export interface StoredInfo {
  audioIndex: number | null;
  origin?: number;
  video: VideoInfo | null;
  alpha: boolean;
  proxy?: { width: number; height: number };
  thumbs?: { interval: number; width: number; height: number; columns: number; rows: number; count: number };
  preview?: { width: number; height: number };
}

export interface MediaRow {
  seq: number;
  id: string;
  name: string;
  type: 'video' | 'audio' | 'image';
  duration: number | null;
  width: number | null;
  height: number | null;
  has_audio: number;
  file: string;
  size: number;
  info: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  deleted: number;
  created_at: string;
}

export const mediaDir = (id: string) => path.join(MEDIA_DIR, id);
export const originalPath = (row: MediaRow) => path.join(mediaDir(row.id), row.file);
export const storedInfo = (row: MediaRow) => JSON.parse(row.info) as StoredInfo;

export function getMediaRow(id: string): MediaRow | undefined {
  return db.prepare('SELECT * FROM media WHERE id = ?').get(id) as unknown as MediaRow | undefined;
}

export function listMediaRows(includeDeleted = false): MediaRow[] {
  return db.prepare(`SELECT * FROM media ${includeDeleted ? '' : 'WHERE deleted = 0'} ORDER BY seq`).all() as unknown as MediaRow[];
}

export function setMediaState(id: string, status: MediaRow['status'], error: string | null, info?: StoredInfo): void {
  if (info) db.prepare('UPDATE media SET status = ?, error = ?, info = ? WHERE id = ?').run(status, error, JSON.stringify(info), id);
  else db.prepare('UPDATE media SET status = ?, error = ? WHERE id = ?').run(status, error, id);
}

export function toMediaInfo(row: MediaRow): MediaInfo {
  const info = storedInfo(row);
  return {
    id: row.id,
    type: row.type,
    width: row.width,
    height: row.height,
    duration: row.duration,
    hasAudio: !!row.has_audio,
    fps: info.video?.fps ?? null,
    frames: info.video?.frames,
  };
}

export function toMediaItem(row: MediaRow, progress?: number): MediaItem {
  const info = storedInfo(row);
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    duration: row.duration,
    width: row.width,
    height: row.height,
    hasAudio: !!row.has_audio,
    size: row.size,
    createdAt: row.created_at,
    status: row.status,
    progress: row.status === 'ready' ? 1 : (progress ?? 0),
    error: row.error,
    fps: info.video?.fps ?? null,
    frames: info.video?.frames,
    hdr: !!info.video?.hdr,
  };
}

/** The media a project may use. */
export function liveMediaMap(): MediaMap {
  return new Map(listMediaRows().map((r) => [r.id, toMediaInfo(r)]));
}
