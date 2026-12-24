import { openSync, readSync, closeSync } from 'node:fs';
import { readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Writable } from 'node:stream';
import CanvasKitInit from 'canvaskit-wasm';
import { create, globals } from 'webgpu';
import { RATE, stereo, type Stereo } from '../../shared/audio/dsp.ts';
import { Mixer, type PcmProvider, type PcmVariant } from '../../shared/audio/mixer.ts';
import type { Tex } from '../../shared/gpu/types.ts';
import { WebGpuGpu, type Readback } from '../../shared/gpu/webgpu.ts';
import { Compositor } from '../../shared/render/compositor.ts';
import { planFrame, shotsOf } from '../../shared/render/plan.ts';
import { TO_C, TO_Y } from '../../shared/render/shaders/video.ts';
import { TextEngine } from '../../shared/text/engine.ts';
import { compileProject, type CompiledProject } from '../../shared/timeline/compile.ts';
import { fpsToRational } from '../../shared/timeline/time.ts';
import { config } from '../config.ts';
import { killAll, startProcess } from '../ffmpeg.ts';
import { flush } from '../files.ts';
import { isPlanar, soundArgs, videoArgs } from './encode.ts';
import { Pictures } from './pictures.ts';
import { pieceName, soundName, type FromWorker, type RenderJob, type ToWorker, type VideoTask } from './protocol.ts';

/**
 * A render process. The server starts a few of them; if one crashes, the
 * server and everybody's work are not affected and the piece is made again.
 */

const send = (message: FromWorker): void => { process.send?.(message); };
const IN_FLIGHT = 3;

process.on('disconnect', () => { killAll(); process.exit(0); });
process.on('SIGTERM', () => { killAll(); process.exit(0); });

// Dawn frees its objects as soon as JavaScript forgets them, so they stay global.
const keep = globalThis as unknown as { gpuRoot: GPU; gpuAdapter: GPUAdapter; gpuDevice: GPUDevice };
let gpuErrors: string[] = [];

async function openGpu(side: number): Promise<WebGpuGpu> {
  Object.assign(globalThis, globals);
  keep.gpuRoot ??= create([]);
  const adapter = await keep.gpuRoot.requestAdapter();
  if (!adapter) throw new Error('No graphics device was found');
  keep.gpuAdapter = adapter;
  const maxTextureDimension2D = Math.min(adapter.limits.maxTextureDimension2D, Math.max(8192, side));
  keep.gpuDevice = await adapter.requestDevice({ requiredLimits: { maxTextureDimension2D } });
  keep.gpuDevice.addEventListener('uncapturederror', (event) => { gpuErrors.push((event as GPUUncapturedErrorEvent).error.message); });
  void keep.gpuDevice.lost.then((info) => {
    if (info.reason === 'destroyed') return;
    console.error('The graphics device was lost:', info.message);
    process.exit(3);
  });
  return new WebGpuGpu(keep.gpuDevice);
}

const ck = await CanvasKitInit({ locateFile: (file: string) => path.join(config.wasmDir, file) });
const text = new TextEngine(ck, (file) => readFile(path.join(config.fontsDir, file)));
const gpu = await openGpu(16384);

interface Context {
  job: RenderJob;
  compiled: CompiledProject;
  compositor: Compositor;
  pictures: Pictures;
  fonts: Promise<unknown>;
}

const contexts = new Map<string, Context>();

function addJob(job: RenderJob): void {
  forget(job.id);
  const items = new Map(job.media.map((m) => [m.item.id, m.item]));
  const { project } = job;
  const fonts = Promise.all([
    ...project.titles.map((t) => text.ensure(t.font, t.text)),
    ...(project.captions ? [text.ensure(project.captions.style.font, project.captions.cues.map((c) => c.text).join(' '))] : []),
  ]);
  const compiled = compileProject(project, (id) => items.get(id));
  const [compositor, pictures] = [new Compositor(gpu, text), new Pictures(gpu, job, compiled)];
  compositor.steady = pictures.steady;
  contexts.set(job.id, { job, compiled, compositor, pictures, fonts });
}

function forget(id: string): void {
  const context = contexts.get(id);
  if (!context) return;
  contexts.delete(id);
  context.pictures.close();
  context.compositor.destroy();
}

/** Starts an encoder and gives back a way to write to it and to wait for its end. */
function encoder(args: string[]): { write: (data: Uint8Array) => Promise<void>; end: () => Promise<void>; kill: () => void } {
  const child = startProcess('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error', ...args], { stdin: 'pipe' });
  const input = child.stdin as Writable;
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => { if (stderr.length < 4000) stderr += d.toString(); });
  child.stdout.resume();
  let broken = false;
  input.on('error', () => { broken = true; });
  const closed = new Promise<number>((resolve, reject) => { child.on('error', reject); child.on('close', (code) => resolve(code ?? 1)); });
  closed.catch(() => undefined);
  const failure = (code: number) => new Error(/no space left/i.test(stderr) ? 'The disk of the server is full.' : `The encoder ended with ${code}: ${stderr.trim().slice(-500)}`);
  return {
    write: (data) => new Promise<void>((resolve, reject) => {
      if (broken) {
        void closed.then((code) => reject(failure(code)), reject);
        return;
      }
      input.write(data, (error) => (error ? void closed.then((code) => reject(failure(code)), reject) : resolve()));
    }),
    end: async () => {
      input.end();
      const code = await closed;
      if (code !== 0) throw failure(code);
    },
    kill: () => child.kill('SIGKILL'),
  };
}

/** Copies rows without the padding the GPU adds. */
function unpad(back: Readback, width: number, height: number, out: Uint8Array, at: number): number {
  if (back.bytesPerRow === width) out.set(back.bytes.subarray(0, width * height), at);
  else for (let y = 0; y < height; y++) out.set(back.bytes.subarray(y * back.bytesPerRow, y * back.bytesPerRow + width), at + y * width);
  back.release();
  return at + width * height;
}

async function makeVideo(context: Context, task: VideoTask): Promise<void> {
  const { job, compiled, compositor, pictures } = context;
  const { width, height } = job;
  await context.fonts;
  const planar = isPlanar(job);
  const target = path.join(job.dir, pieceName(task.index, job.format));
  const temp = path.join(job.dir, `tmp-${process.pid}-${pieceName(task.index, job.format)}`);
  const output = encoder(videoArgs(job, fpsToRational(job.project.fps), temp));
  const planes: { tex: Tex[]; free: boolean }[] = [];
  const bytes = planar ? (width * height * 3) / 2 : width * height * 4;
  const buffers: Uint8Array[] = [];
  gpuErrors = [];
  let made = 0;
  let writing: Promise<void> = Promise.resolve();
  const pending: Promise<void>[] = [];
  try {
    for (let k = task.from; k < task.to; k++) {
      const plan = planFrame(compiled, k);
      await pictures.prepare(shotsOf(plan));
      const { tex } = compositor.render(compiled, plan, width, height, pictures.get);
      let reads: Promise<Readback>[];
      let slot: (typeof planes)[number] | undefined;
      if (planar) {
        slot = planes.find((p) => p.free);
        if (!slot) planes.push((slot = { free: true, tex: [gpu.createTexture(width, height, 'r8'), gpu.createTexture(width / 2, height / 2, 'r8'), gpu.createTexture(width / 2, height / 2, 'r8')] }));
        slot.free = false;
        gpu.draw({ shader: TO_Y, textures: [tex], target: slot.tex[0], blend: 'copy' });
        gpu.draw({ shader: TO_C, textures: [tex], uniforms: { texel: 1 / width, which: 0 }, target: slot.tex[1], blend: 'copy' });
        gpu.draw({ shader: TO_C, textures: [tex], uniforms: { texel: 1 / width, which: 1 }, target: slot.tex[2], blend: 'copy' });
        reads = slot.tex.map((t) => gpu.read(t));
      } else reads = [gpu.read(tex)];
      compositor.finish();

      const before = writing;
      const step = (async () => {
        const backs = await Promise.all(reads);
        const data = buffers.pop() ?? new Uint8Array(bytes);
        if (planar) {
          let at = unpad(backs[0], width, height, data, 0);
          at = unpad(backs[1], width / 2, height / 2, data, at);
          unpad(backs[2], width / 2, height / 2, data, at);
        } else unpad(backs[0], width * 4, height, data, 0);
        if (slot) slot.free = true;
        await before;
        await output.write(data);
        buffers.push(data);
        made++;
        if (made % 8 === 0) send({ type: 'progress', amount: 8 });
      })();
      step.catch(() => undefined);
      writing = step;
      pending.push(step);
      if (pending.length >= IN_FLIGHT) await pending.shift();
      if (gpuErrors.length > 0) throw new Error(`Graphics error: ${gpuErrors[0].slice(0, 600)}`);
    }
    await writing;
    await output.end();
    await flush(temp);
    await rename(temp, target);
    send({ type: 'progress', amount: made % 8 });
  } catch (error) {
    output.kill();
    await writing.catch(() => undefined);
    await rm(temp, { force: true });
    throw error;
  } finally {
    for (const p of planes) for (const t of p.tex) gpu.destroyTexture(t);
  }
}

/** Reads the prepared samples straight from the disk. */
class DiskSamples implements PcmProvider {
  private files = new Map<string, number | null>();
  private job: RenderJob;
  private bytes = Buffer.alloc(0);

  constructor(job: RenderJob) { this.job = job; }

  private open(id: string, variant: PcmVariant): number | null {
    const key = `${id}:${variant}`;
    let fd = this.files.get(key);
    if (fd === undefined) {
      const media = this.job.media.find((m) => m.item.id === id);
      const file = variant === 'clean' ? media?.clean ?? media?.sound : media?.sound;
      fd = file ? openSync(file, 'r') : null;
      this.files.set(key, fd);
    }
    return fd;
  }

  read(id: string, variant: PcmVariant, from: number, count: number, out: Stereo): boolean {
    out.l.fill(0, 0, count);
    out.r.fill(0, 0, count);
    const fd = this.open(id, variant);
    const skip = Math.max(0, -from);
    if (fd === null || skip >= count) return true;
    const length = (count - skip) * 4;
    if (this.bytes.length < length) this.bytes = Buffer.alloc(length);
    const got = readSync(fd, this.bytes, 0, length, (from + skip) * 4);
    const samples = new Int16Array(this.bytes.buffer, this.bytes.byteOffset, got >> 1);
    for (let i = 0; i + 1 < samples.length; i += 2) {
      out.l[skip + (i >> 1)] = samples[i] / 32768;
      out.r[skip + (i >> 1)] = samples[i + 1] / 32768;
    }
    return true;
  }

  close(): void {
    for (const fd of this.files.values()) if (fd !== null) closeSync(fd);
  }
}

async function makeSound({ job, compiled }: Context): Promise<void> {
  const target = path.join(job.dir, soundName(job.format));
  const temp = path.join(job.dir, `tmp-${process.pid}-${soundName(job.format)}`);
  const samples = new DiskSamples(job);
  const mixer = new Mixer(compiled, samples);
  const start = Math.round((job.from / compiled.fps) * RATE);
  const end = Math.round((job.to / compiled.fps) * RATE);
  if (start > 0) mixer.seek(start);
  const output = encoder(soundArgs(job, temp));
  const BLOCK = 9600;
  const block = stereo(BLOCK);
  let reported = 0;
  try {
    for (let at = start; at < end; at += BLOCK) {
      const n = Math.min(BLOCK, end - at);
      mixer.render(n, block);
      const data = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        data[i * 2] = block.l[i];
        data[i * 2 + 1] = block.r[i];
      }
      await output.write(new Uint8Array(data.buffer));
      reported += n / RATE;
      if (reported >= 5) {
        send({ type: 'progress', amount: reported });
        reported = 0;
      }
    }
    await output.end();
    await flush(temp);
    await rename(temp, target);
    send({ type: 'progress', amount: reported });
  } catch (error) {
    output.kill();
    await rm(temp, { force: true });
    throw error;
  } finally {
    samples.close();
  }
}

let busy: Promise<void> = Promise.resolve();
process.on('message', (message: ToWorker) => {
  busy = busy.then(async () => {
    if (message.type === 'job') return addJob(message.job);
    if (message.type === 'forget') return forget(message.id);
    try {
      const context = contexts.get(message.id);
      if (!context) throw new Error('The render process does not know this export');
      if (message.type === 'video') await makeVideo(context, message);
      else await makeSound(context);
      send({ type: 'done' });
    } catch (error) {
      send({ type: 'failed', message: (error as Error).message });
    }
  });
});
send({ type: 'ready' });
