// Upload, list, serve and delete media.

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Project } from '../shared/model.ts';
import { MAX_UPLOAD, TMP_DIR } from './config.ts';
import { commitFile, db, fsyncPath } from './db.ts';
import { HttpError, contentType, notFound, sendJson } from './http.ts';
import {
  type MediaRow,
  type StoredInfo,
  getMediaRow,
  listMediaRows,
  mediaDir,
  originalPath,
  toMediaItem,
} from './media-db.ts';
import { type Probe, Unusable, probeFile } from './probe.ts';
import { cancelProcessing, enqueue, progressOf } from './processing.ts';

export const mediaJson = (row: MediaRow) => toMediaItem(row, progressOf(row.id));

export function requireMedia(id: string): MediaRow {
  const row = getMediaRow(id);
  if (!row || row.deleted) throw notFound('The media file');
  return row;
}

// Analysing many files at once would starve everything else.
let analysing = 0;
const turns: (() => void)[] = [];
async function withTurn<T>(job: () => Promise<T>): Promise<T> {
  if (analysing >= 4) await new Promise<void>((r) => turns.push(r));
  else analysing++;
  try {
    return await job();
  } finally {
    const next = turns.shift();
    if (next) next();
    else analysing--;
  }
}

function cleanName(raw: string | null): string {
  const name = (raw ?? '').replace(/[\u0000-\u001f]/g, '').split(/[\\/]/).pop()!.trim();
  return name.slice(-200) || 'untitled';
}

export async function upload(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const name = cleanName(url.searchParams.get('name'));
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > MAX_UPLOAD) {
    req.resume();
    throw new HttpError(400, 'Files can be up to 2 GB.');
  }
  const id = randomUUID();
  const tmp = path.join(TMP_DIR, `upload-${id}`);
  let size = 0;
  let tooBig = false;
  try {
    const counter = new Transform({
      transform(chunk: Buffer, _enc, done) {
        size += chunk.length;
        if (size > MAX_UPLOAD) tooBig = true;
        done(null, tooBig ? Buffer.alloc(0) : chunk);
      },
    });
    await pipeline(req, counter, fs.createWriteStream(tmp));
    if (tooBig) throw new HttpError(400, 'Files can be up to 2 GB.');
    if (!size) throw new HttpError(400, 'The file is empty.');

    let probe: Probe;
    try {
      probe = await withTurn(() => probeFile(tmp));
    } catch (e) {
      if (e instanceof Unusable) throw new HttpError(400, e.message);
      throw e;
    }

    const ext = /\.[a-z0-9]{1,8}$/i.exec(name)?.[0].toLowerCase() ?? '';
    const file = `original${ext}`;
    fs.mkdirSync(mediaDir(id), { recursive: true });
    commitFile(tmp, path.join(mediaDir(id), file));
    fsyncPath(path.dirname(mediaDir(id)));
    const info: StoredInfo = { audioIndex: probe.audioIndex, origin: probe.origin, video: probe.video, alpha: probe.alpha };
    db.prepare(
      `INSERT INTO media (id, name, type, duration, width, height, has_audio, file, size, info, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?)`,
    ).run(id, name, probe.type, probe.duration, probe.width, probe.height, probe.hasAudio ? 1 : 0, file, size, JSON.stringify(info), new Date().toISOString());
    enqueue(id);
    sendJson(res, 201, mediaJson(getMediaRow(id)!));
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function list(res: ServerResponse): void {
  sendJson(res, 200, { media: listMediaRows().map(mediaJson) });
}

function projectsUsing(mediaId: string): string[] {
  const rows = db.prepare('SELECT data FROM projects').all() as { data: string }[];
  const names: string[] = [];
  for (const row of rows) {
    const p = JSON.parse(row.data) as Project;
    if ([...p.clips, ...(p.overlays ?? []), ...p.audio].some((c) => c.mediaId === mediaId)) names.push(p.name);
  }
  return names;
}

function exportsNeeding(mediaId: string): boolean {
  const rows = db.prepare("SELECT snapshot FROM exports WHERE status IN ('queued','running')").all() as { snapshot: string }[];
  return rows.some((r) => {
    const p = JSON.parse(r.snapshot) as Project;
    return [...p.clips, ...(p.overlays ?? []), ...p.audio].some((c) => c.mediaId === mediaId);
  });
}

/** Remove the files of deleted media once no export needs them. */
export function collectDeleted(): void {
  for (const row of listMediaRows(true)) {
    if (!row.deleted || exportsNeeding(row.id)) continue;
    cancelProcessing(row.id);
    fs.rmSync(mediaDir(row.id), { recursive: true, force: true });
    db.prepare('DELETE FROM media WHERE id = ?').run(row.id);
  }
}

export function remove(res: ServerResponse, id: string): void {
  const row = requireMedia(id);
  const used = projectsUsing(id);
  if (used.length) throw new HttpError(409, `"${row.name}" is used in ${used.length === 1 ? `the project "${used[0]}"` : `${used.length} projects`}. Remove it there first.`);
  db.prepare('UPDATE media SET deleted = 1 WHERE id = ?').run(id);
  collectDeleted();
  res.writeHead(204);
  res.end();
}

export function originalType(row: MediaRow): string {
  const type = contentType(originalPath(row));
  if (type !== 'application/octet-stream') return type;
  return row.type === 'video' ? 'video/mp4' : row.type === 'audio' ? 'audio/mpeg' : 'image/jpeg';
}
