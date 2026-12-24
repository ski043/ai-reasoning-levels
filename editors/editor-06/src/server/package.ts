// A project with its files in one piece, to keep it, or to go on with it on another computer.
//
// A package is a tar file. First comes project.json, a Manifest, then the originals of all files the project uses.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { open } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { MediaItem, Project, ProjectInput } from '@shared/types';
import { mediaIdsOf } from '@shared/timing';
import { checkProject } from '@shared/validate';
import type { AppContext } from './context';
import { HttpError, logError } from './errors';
import { newId } from './files';
import { contentDisposition, JSON_LIMIT } from './http';
import { bodyOf, cleanName, writeFrom } from './intake';
import type { Media, Staged } from './media';
import type { Projects } from './projects';
import type { Claim, Storage } from './storage';
import { BrokenTar, readTar, tarEnd, tarHeader, tarPadding, tarSize, type TarEntry } from './tar';

type Context = Pick<AppContext, 'dataDir'> & { media: Media; projects: Projects; storage: Storage };

const FORMAT = 1, MANIFEST = 'project.json';
interface PackedFile { /** As the project names it. */ id: string; name: string; /** Name of the entry. */ entry: string }
interface Manifest { rushes: number; project: ProjectInput; media: PackedFile[] }

// ---------------------------------------------------------------- writing

export async function sendPackage(ctx: Context, req: IncomingMessage, res: ServerResponse, { id: _id, version: _version, ...project }: Project): Promise<void> {
  const files = mediaIdsOf(project).map((id, i) => {
    const { name, size } = ctx.media.need(id);
    return { size, path: ctx.media.originalPath(id), packed: { id, name, entry: entryName(i, name, ctx.media.extension(id)) } };
  });
  for (const { packed } of files) await ctx.media.needOriginal(packed.id);
  const manifest: Manifest = { rushes: FORMAT, project, media: files.map((f) => f.packed) };
  const head = Buffer.from(JSON.stringify(manifest));
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream', 'Content-Length': tarSize([head.length, ...files.map((f) => f.size)]),
    'Content-Disposition': contentDisposition('attachment', `${project.name.trim() || 'Untitled'}.rushes`), 'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') { res.end(); return; }
  const now = new Date();
  await pipeline(async function* () {
    yield tarHeader(MANIFEST, head.length, now);
    yield head;
    yield tarPadding(head.length);
    for (const f of files) {
      yield tarHeader(f.packed.entry, f.size, now);
      yield* createReadStream(f.path, { highWaterMark: 256 * 1024 }) as AsyncIterable<Buffer>;
      yield tarPadding(f.size);
    }
    yield tarEnd();
  }, res).catch((e: unknown) => {
    // The length was announced, so whoever downloads this sees that something is missing.
    if (!res.destroyed) logError('sending a package', e);
    res.destroy();
  });
}

/** Readable for people who look inside, and plain enough for every program. */
function entryName(i: number, name: string, ext: string): string {
  const base = name.replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .()-]+/g, '_').trim().slice(0, 60);
  return `media/${String(i + 1).padStart(3, '0')} ${base || 'file'}.${ext}`;
}

// ---------------------------------------------------------------- reading

/** Makes a new project from a package. Its files are checked like any upload. Everything appears together, or nothing does. */
export async function receivePackage(ctx: Context, req: IncomingMessage, accept: () => void): Promise<string> {
  const claim = await ctx.storage.claim(Number(req.headers['content-length']) || 0), entries = readTar(bodyOf(req));
  try {
    accept();
    return await unpack(ctx, entries, claim);
  } catch (e) {
    throw e instanceof BrokenTar ? new HttpError(400, `This package is damaged: ${e.message}. Save it again where it comes from.`) : e;
  } finally {
    claim.release();
    await entries.return(undefined);
  }
}

async function unpack(ctx: Context, entries: AsyncGenerator<TarEntry>, claim: Claim): Promise<string> {
  const { project, media } = await readManifest(entries), projectId = newId('p');
  const missing = new Map(media.map((f) => [f.entry, f]));
  /** By the id in the package: what is here already, and what is new and still being looked at. */
  const known = new Map<string, MediaItem>(), coming: { id: string; staged: Promise<Staged> }[] = [], committed: MediaItem[] = [];
  try {
    for await (const { name, size, data } of entries) {
      const file = missing.get(name);
      if (!file) continue;
      missing.delete(name);
      const twin = twinOf(ctx.media, file.id, size), content = twin ? await unlessSame(data, ctx.media.originalPath(twin.id)) : data;
      if (!content) { claim.used(size); known.set(file.id, twin!); continue; }
      const arrived = Promise.withResolvers<void>();
      const staged = ctx.media.stage(cleanName(file.name), projectId, async (path) => { await writeFrom(content, path, ctx.storage, claim); arrived.resolve(); });
      staged.catch(arrived.reject);
      coming.push({ id: file.id, staged });
      // Looking at it takes a while, and the next file can arrive in the meantime.
      await arrived.promise;
    }
    const [lost] = missing.values();
    if (lost) throw new HttpError(400, `This package is incomplete: ${lost.name} is missing.`);
    const fresh = await Promise.all(coming.map(async ({ id, staged }) => ({ id, staged: await staged })));
    for (const { id, staged } of fresh) known.set(id, staged.item);

    const ours = withOurFiles(project, known), items = new Map([...known.values()].map((m) => [m.id, m]));
    const problem = checkProject(ours, (id) => items.get(id));
    if (problem) throw new HttpError(400, `The project in this package cannot be used. ${problem.message}.`);
    for (const { staged } of fresh) committed.push(await ctx.media.commit(staged));
    return await ctx.projects.create(ours, projectId);
  } catch (e) {
    for (const { id } of committed) await ctx.media.remove(id);
    throw e;
  } finally {
    for (const result of await Promise.allSettled(coming.map((c) => c.staged))) if (result.status === 'fulfilled') await ctx.media.discard(result.value);
  }
}

const notOurs = () => new HttpError(400, 'This file is not a project package from Rushes.');

async function readManifest(entries: AsyncGenerator<TarEntry>): Promise<Manifest> {
  const first = await entries.next().catch((e: unknown) => { throw e instanceof BrokenTar ? notOurs() : e; });
  if (first.done || first.value.name !== MANIFEST || first.value.size > JSON_LIMIT) throw notOurs();
  const parts: Buffer[] = [];
  for await (const part of first.value.data) parts.push(part);
  let manifest: Partial<Manifest> | null;
  try { manifest = JSON.parse(Buffer.concat(parts).toString()) as Partial<Manifest> | null; } catch { throw notOurs(); }
  if (typeof manifest?.rushes === 'number' && manifest.rushes > FORMAT) throw new HttpError(400, 'This package was made by a newer version of Rushes. Update Rushes to open it.');
  const isFile = (f: unknown) => typeof f === 'object' && f !== null && (['id', 'name', 'entry'] as const).every((key) => typeof (f as Record<string, unknown>)[key] === 'string');
  if (manifest?.rushes !== FORMAT || typeof manifest.project !== 'object' || !manifest.project || !Array.isArray(manifest.media) || !manifest.media.every(isFile)) throw notOurs();
  return manifest as Manifest;
}

/** A file here that may be the same one. Whether it is, only its content says. */
function twinOf(media: Media, id: string, size: number): MediaItem | undefined {
  const same = media.list().filter((m) => m.size === size);
  return same.find((m) => m.id === id) ?? same[0];
}

/** Null when `data` is the same as the file. Otherwise all of `data` from its beginning. */
async function unlessSame(data: AsyncGenerator<Buffer>, path: string): Promise<AsyncIterable<Buffer> | null> {
  const file = await open(path);
  try {
    for (let same = 0; ;) {
      const next = await data.next();
      if (next.done) return null;
      const chunk = next.value, mine = Buffer.alloc(chunk.length);
      const { bytesRead } = await file.read(mine, 0, mine.length, same);
      if (bytesRead === chunk.length && mine.equals(chunk)) { same += chunk.length; continue; }
      return (async function* () {
        if (same) yield* createReadStream(path, { end: same - 1 }) as AsyncIterable<Buffer>;
        yield chunk;
        yield* data;
      })();
    }
  } finally { await file.close(); }
}

/** How far another ffmpeg may be off when it measures the length of a file, in seconds. */
const MEASURED = 0.5;

/** The project with the ids its files have here. Nothing is known about its shape yet. */
function withOurFiles(project: ProjectInput, files: Map<string, MediaItem>): ProjectInput {
  const swap = (list: unknown) => (!Array.isArray(list) ? list : list.map((item: { mediaId?: string; out?: number; synced?: { to?: string } } | null) => {
    const m = files.get(item?.mediaId ?? ''), partner = files.get(item?.synced?.to ?? '');
    if (!m) return item;
    const past = m.duration !== null && typeof item!.out === 'number' && item!.out > m.duration && item!.out < m.duration + MEASURED;
    return { ...item, mediaId: m.id, ...(partner ? { synced: { ...item!.synced, to: partner.id } } : {}), ...(past ? { out: m.duration } : {}) };
  }));
  // Whoever sends a project somewhere does not want it to go away by itself.
  const { blank: _blank, ...rest } = project;
  return { ...rest, clips: swap(project.clips), audio: swap(project.audio), ...(project.overlays ? { overlays: swap(project.overlays) } : {}) } as ProjectInput;
}
