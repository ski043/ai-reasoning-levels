/** A small library of music and sound effects, made by code so that it is free to use. */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, TMP_DIR } from './config.ts';
import { newId, notFound } from './util.ts';
import { sendFile, sendJson, type Ctx } from './http.ts';
import { apiMedia, listRecords } from './store.ts';
import { importFile } from './media.ts';
import { TRACKS, renderTrack } from './synth.ts';

const cacheDir = path.join(DATA_DIR, 'library');

function fileFor(id: string): string {
  const track = TRACKS.find((t) => t.id === id);
  if (!track) throw notFound('This sound does not exist');
  const file = path.join(cacheDir, `${id}-v1.wav`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const tmp = `${file}.${newId()}.tmp`;
    fs.writeFileSync(tmp, renderTrack(track));
    fs.renameSync(tmp, file);
  }
  return file;
}

export function list(ctx: Ctx): void {
  sendJson(ctx.res, 200, { tracks: TRACKS.map(({ id, name, kind, duration }) => ({ id, name, kind, duration })) });
}

export async function preview(ctx: Ctx): Promise<void> {
  await sendFile(ctx, fileFor(ctx.params[0]!), { type: 'audio/wav' });
}

/** Put a library sound into the media list (only once). */
export async function add(ctx: Ctx): Promise<void> {
  const file = fileFor(ctx.params[0]!);
  const track = TRACKS.find((t) => t.id === ctx.params[0])!;
  const name = `${track.name}.wav`;
  const size = fs.statSync(file).size;
  const have = listRecords().find((r) => r.name === name && r.size === size);
  if (have) return sendJson(ctx.res, 200, apiMedia(have));
  const tmp = path.join(TMP_DIR, `library-${newId()}.wav`);
  fs.copyFileSync(file, tmp);
  try {
    sendJson(ctx.res, 201, apiMedia(await importFile(tmp, name)));
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
