// Makes one export: picture and sound at the same time, then the final file.
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { toRate } from '@shared/timing';
import type { ExportFormat, ExportJob } from '@shared/types';
import type { AppContext } from '../context';
import { DISK_FULL, HttpError, isAbort, isDiskFull, logError } from '../errors';
import { exists } from '../files';
import { picturesIn, type Chunk, type Crew } from './crew';
import { HARDWARE_ENCODER } from './encoder';
import { framesIn, infoText, makeFinal, writeInfo } from './final';
import { fingerprintsOf } from './fingerprint';
import { formatOf, FORMATS } from './formats';
import { makeGif } from './gif';
import { hardwareWorks } from './hardware';
import { load } from './loaded';
import { secondsOf } from './plan';
import type { ChunkStyle, SoundJob } from './protocol';
import type { Snapshot } from './snapshot';
import { makeSound } from './sound';
import type { SpareChunks } from './spare';
import { cancelled, WorkerFailure } from './worker';

/** The sound of a video before it is joined with the pictures. */
const SOUND = 'sound.m4a';

export const exportFolder = (dataDir: string, id: string) => join(dataDir, 'exports', id);
export const exportFile = (dataDir: string, job: Pick<ExportJob, 'id' | 'options'>) => join(exportFolder(dataDir, job.id), FORMATS[formatOf(job)].file);

/** A chunk and the name of its content. */
interface Part extends Chunk { key: string; name: string; /** Bytes, once it is there. */ size: number }

export class Production {
  readonly #folder: string;
  readonly #format: ExportFormat;
  readonly #step: number;
  readonly #pictures: number;
  #parts: Part[] = [];
  #sound = 0;
  #final = 0;
  /** What is still being done with finished parts. */
  #care: Promise<void>[] = [];

  constructor(private readonly ctx: Pick<AppContext, 'dataDir' | 'media' | 'storage'>, private readonly crew: Crew, private readonly spare: SpareChunks, private readonly job: ExportJob, private readonly snapshot: Snapshot) {
    this.#folder = exportFolder(ctx.dataDir, job.id);
    this.#format = formatOf(job);
    this.#step = snapshot.step ?? 1;
    this.#pictures = picturesIn(snapshot.range, this.#step);
  }

  /** 0..1 */
  get progress(): number {
    const { weight } = FORMATS[this.#format], pictures = this.#parts.reduce((sum, c) => sum + c.frames, 0);
    return (weight.picture * pictures) / this.#pictures + weight.sound * this.#sound + weight.final * this.#final;
  }

  /** Resolves to the size of the finished file. Goes on where an earlier server stopped. */
  async run(signal: AbortSignal): Promise<number> {
    const out = FORMATS[this.#format].file, path = join(this.#folder, out);
    await mkdir(this.#folder, { recursive: true });
    if (!(await exists(path))) {
      if (FORMATS[this.#format].picture) await this.#makePictureFile(out, signal);
      else await this.#makeSound(this.#format as 'mp3' | 'wav', out, signal);
    }
    for (const name of await readdir(this.#folder)) if (name !== out) await rm(join(this.#folder, name), { force: true });
    return (await stat(path)).size;
  }

  async #makePictureFile(out: string, signal: AbortSignal): Promise<void> {
    const { width, height } = this.job, { num, den } = toRate(this.snapshot.scenario.project.fps);
    // GIFs are encoded again, and that one is better with colour edges.
    const hardware = this.#format === 'mp4' && await hardwareWorks({ width, height, fps: num / den });
    try { await this.#encodeWith(hardware ? 'hardware' : 'x264', out, signal); } catch (e) {
      if (!(e instanceof WorkerFailure) || e.error.code !== HARDWARE_ENCODER) throw e;
      logError(`export ${this.job.id}`, 'the encoder of this computer has given up, going on with x264');
      await this.#encodeWith('x264', out, signal);
    }
  }

  async #encodeWith(encoder: ChunkStyle['encoder'], out: string, signal: AbortSignal): Promise<void> {
    const style: ChunkStyle = { encoder, quality: this.#format === 'gif' ? 'high' : this.job.options.quality ?? 'standard', step: this.#step };
    await this.#plan(style);
    if (signal.aborted) throw cancelled();
    await this.#makeParts(style, signal);
    if (await this.#join(out, signal)) return;
    await this.#dropWrongParts();
    await this.#makeParts(style, signal);
    if (!(await this.#join(out, signal))) throw new Error('The finished file does not have the right length');
  }

  /** Finds out what is there already: parts from before the server was stopped, and those of earlier exports. A part only gets its name once it is complete. */
  async #plan(style: ChunkStyle): Promise<void> {
    const { scenario, chunks } = this.snapshot, keys = await fingerprintsOf(load(scenario), chunks, style);
    this.#parts = chunks.map((r, i) => {
      const name = `chunk-${String(i).padStart(5, '0')}-${keys[i]}.mp4`;
      return { ...r, key: keys[i], name, out: join(this.#folder, name), done: false, frames: 0, size: 0 };
    });
    for (const p of this.#parts) {
      if (!(await exists(p.out)) && !(await this.spare.take(this.job.projectId, p.key, p.out))) continue;
      p.done = true;
      p.frames = picturesIn(p, this.#step);
      p.size = await sizeOf(p.out);
    }
    if (await exists(join(this.#folder, SOUND))) this.#sound = 1;
  }

  async #makeParts(style: ChunkStyle, signal: AbortSignal): Promise<void> {
    const failed = new AbortController(), either = AbortSignal.any([signal, failed.signal]), { id, projectId } = this.job;
    const care = async (p: Part, usual: boolean) => {
      p.size = await sizeOf(p.out);
      if (usual) await this.spare.keep(projectId, p.key, p.out);
      await this.#askForRoom();
    };
    const onDone = (c: Chunk, usual: boolean) => { this.#care.push(care(c as Part, usual)); };
    const picture = this.crew.render({ id, scenario: this.snapshot.scenario, style, chunks: this.#parts, signal: either, onDone });
    const sound = this.#sound === 1 || !FORMATS[this.#format].sound ? null : this.#makeSound('m4a', SOUND, either);
    let failure: unknown = null;
    // One failure stops the other part too, and nothing goes on once this function has ended.
    const watch = (p: Promise<void> | null) => p?.catch((e) => { failure ??= e; failed.abort(); });
    await Promise.all([watch(picture), watch(sound)]);
    await Promise.all(this.#care.splice(0));
    if (failure) throw failure;
  }

  async #makeSound(format: SoundJob['format'], name: string, signal: AbortSignal): Promise<void> {
    const { options: { quality = 'standard', loudness = null } } = this.job;
    const info = format === 'm4a' ? null : join(this.#folder, await writeInfo(this.#folder, this.#info));
    await makeSound(this.ctx.media, this.snapshot, { format, quality, loudness, info, out: join(this.#folder, name), signal, onPart: (part) => { this.#sound = 0.99 * part; } });
    this.#sound = 1;
  }

  get #info(): string { return infoText(this.job.name, this.job.chapters, this.job.duration); }

  /** false: something on the disk is not what was written. */
  async #join(out: string, signal: AbortSignal): Promise<boolean> {
    const { width, height, fps, duration } = this.job, onPart = (part: number) => { this.#final = part; };
    const common = { folder: this.#folder, chunks: this.#parts.map((p) => p.name), out, frames: this.#pictures, duration };
    // For a moment everything is there twice.
    await this.ctx.storage.need(this.#written);
    try {
      return await (this.#format === 'gif' ? makeGif(common, signal, onPart) : makeFinal({ ...common, sound: SOUND, width, height, fps, info: this.#info }, signal, onPart));
    } catch (e) {
      if (isAbort(e) || (e instanceof WorkerFailure && isDiskFull(e.error))) throw e;
      logError(`joining export ${this.job.id}`, e);
      return false;
    }
  }

  async #dropWrongParts(): Promise<void> {
    logError(`export ${this.job.id}`, 'the joined file is wrong, checking its parts');
    for (const p of this.#parts) {
      if ((await framesIn(p.out)) === picturesIn(p, this.#step)) continue;
      await rm(p.out, { force: true });
      p.done = false;
      p.size = 0;
    }
    await rm(join(this.#folder, SOUND), { force: true });
    this.#sound = 0;
  }

  get #written(): number { return this.#parts.reduce((sum, p) => sum + p.size, 0); }

  /** In time: a worker that finds the disk full gives up. Whether there is enough for the rest will be seen. */
  async #askForRoom(): Promise<void> {
    const { storage } = this.ctx, pictures = this.#parts.reduce((sum, p) => sum + (p.done ? picturesIn(p, this.#step) : 0), 0);
    // Nobody knows how large the other pictures get, so this is a guess. That all there is will be written a second time is not.
    await storage.prepareFor(this.#written * ((2 * this.#pictures) / pictures - 1));
    await storage.need(this.#written).catch(() => {});
  }
}

const sizeOf = (path: string): Promise<number> => stat(path).then((s) => s.size, () => 0);

/** What to tell people about a failed export. */
export function explain(e: unknown): string {
  const error = e instanceof WorkerFailure ? e.error : null;
  if (e instanceof HttpError) return e.message;
  if (isDiskFull(error ?? e)) return DISK_FULL;
  return error?.message ?? 'The export stopped because of an unexpected problem. Start it again.';
}
