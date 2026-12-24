// Child process for work that is heavy or runs native code on files people upload: pictures and sound analysis.
// Started by worker.ts with one task as JSON; answers with one message.
import { createWriteStream } from 'node:fs';
import { open, readFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { LoudnessMeter } from '@shared/audio/loudness';
import { PeakBuilder } from '@shared/audio/peaks';
import { killAll, skipDamage, soundArgs, track } from './ffmpeg';
import { tracksOfSound } from './tracks';
import type { ImageResult, ImageTask, PosterTask, SoundResult, SoundTask, WorkerTask } from './worker';

const POSTER_WIDTH = 320;

process.once('disconnect', () => { killAll(); process.exit(1); });

function perform(task: WorkerTask): Promise<unknown> {
  switch (task.kind) {
    case 'image': return makeImage(task);
    case 'poster': return makePoster(task);
    case 'animation': return import('./animation').then((m) => m.unpackAnimatedWebp(task.input, task.output));
    case 'sound': return makeSound(task);
  }
}

try {
  const result = await perform(JSON.parse(process.argv[2]) as WorkerTask);
  process.send!({ result }, () => process.exit(0));
} catch (e) {
  process.send!({ error: e instanceof Error ? e.message : String(e), code: (e as NodeJS.ErrnoException | undefined)?.code }, () => process.exit(1));
}

// ---------------------------------------------------------------- pictures

type Canvas = import('@napi-rs/canvas').Canvas;

/** Upright 8 bit sRGB version of any image, plus its poster. */
async function makeImage(t: ImageTask): Promise<ImageResult> {
  const { openPicture } = await import('./pictures');
  const { createCanvas } = await import('@napi-rs/canvas');
  const pic = await openPicture(t.input, t.maxSide);
  const scale = Math.min(1, t.maxSide / Math.max(pic.image.width, pic.image.height));
  const w = Math.max(1, Math.round(pic.image.width * scale)), h = Math.max(1, Math.round(pic.image.height * scale));
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic.image, 0, 0, w, h);
  const alpha = hasClearPixels(canvas);
  const ext = alpha || pic.lossless ? 'png' : 'jpg';
  await save(`${t.outFolder}/image.${ext}`, await (ext === 'png' ? canvas.encode('png') : canvas.encode('jpeg', 95)));
  await savePoster(canvas, alpha, `${t.outFolder}/poster.jpg`);
  return { width: pic.width, height: pic.height, alpha, ext };
}

/** Small JPEG of a picture that may be transparent. */
async function makePoster(t: PosterTask): Promise<null> {
  const { loadImage, createCanvas } = await import('@napi-rs/canvas');
  const image = await loadImage(await readFile(t.input));
  const canvas = createCanvas(image.width, image.height);
  canvas.getContext('2d').drawImage(image, 0, 0);
  await savePoster(canvas, hasClearPixels(canvas), t.output);
  return null;
}

function hasClearPixels(canvas: Canvas): boolean {
  const bytes = canvas.data();
  for (let i = 3; i < bytes.length; i += 4) if (bytes[i] !== 255) return true;
  return false;
}

async function savePoster(source: Canvas, alpha: boolean, path: string) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const w = Math.min(POSTER_WIDTH, source.width), h = Math.max(1, Math.round((source.height * w) / source.width));
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (alpha) {
    // A checkerboard shows light and dark logos equally well.
    ctx.fillStyle = '#6d7470';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#878e8a';
    for (let y = 0; y < h; y += 12) for (let x = (y / 12) % 2 ? 12 : 0; x < w; x += 24) ctx.fillRect(x, y, 12, 12);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  await save(path, await canvas.encode('jpeg', 85));
}

function round(x: number, steps: number) { return Math.round(x * steps) / steps; }

async function save(path: string, data: Uint8Array) {
  const f = await open(path, 'w');
  try { await f.writeFile(data); await f.sync(); } finally { await f.close(); }
}

// ---------------------------------------------------------------- sound

async function makeSound(t: SoundTask): Promise<SoundResult> {
  const tracks = await tracksOfSound(t.input, t.audio, t.frames / 48_000), args = soundArgs(t.input, t.audio, tracks);
  let complained = false;
  const first = decodeSound(t, args, () => { complained = true; });
  await first.catch(() => {});
  const skip = complained && t.audio.codec === 'aac' ? await skipDamage(t.input, tracks) : [];
  if (!skip.length) return first;
  // An older ffmpeg cannot leave packets out. Then the first result has to do.
  return decodeSound(t, [...skip, ...args]).catch(() => decodeSound(t, args));
}

/** Decodes to 48 kHz stereo of exactly `frames` samples and measures it on the way. */
async function decodeSound(t: SoundTask, args: string[], onComplaint = () => {}): Promise<SoundResult> {
  const total = t.frames * 4;
  const peaks = new PeakBuilder(), buckets: Uint8Array[] = [], meter = new LoudnessMeter();
  const out = createWriteStream(t.pcm, { highWaterMark: 1 << 20 });
  const child = track(spawn('ffmpeg', [...args, '-max_error_rate', '1', '-f', 's16le', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] }));
  child.stderr.on('data', onComplaint);
  const failed = new Promise<never>((_, reject) => { child.once('error', reject); out.once('error', reject); });
  failed.catch(() => {});
  const ended = new Promise<number | null>((resolve) => child.once('close', resolve));

  let written = 0, rest: Buffer = Buffer.alloc(0), told = 0;
  const add = async (bytes: Buffer) => {
    const samples = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    buckets.push(peaks.push(samples));
    meter.push(samples);
    written += bytes.length;
    if (!out.write(bytes)) await Promise.race([once(out, 'drain'), failed]);
    if (written - told > total / 50) { told = written; process.send!({ progress: written / total }); }
  };
  const read = async () => {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      const all = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const usable = Math.min(all.length - (all.length % 4), total - written);
      if (usable > 0) await add(all.subarray(0, usable));
      rest = all.subarray(all.length - (all.length % 4));
      if (written >= total) { child.kill('SIGKILL'); break; }
    }
  };
  try {
    await Promise.race([read(), failed]);
    if (written < total) {
      // Silence must not hide that ffmpeg was killed or could not read the file at all.
      const code = await Promise.race([ended, failed]);
      if (code === null || (code !== 0 && !written)) throw new Error(`ffmpeg decoded ${written} of ${total} bytes of sound (exit code ${code})`);
    }
    // A file whose sound stops early is silent from there on.
    const silence = Buffer.alloc(1 << 18);
    while (written < total) await add(silence.subarray(0, Math.min(silence.length, total - written)));
    out.end();
    await Promise.race([once(out, 'finish'), failed]);
    await save(t.peaks, Buffer.concat([...buckets, peaks.finish()]));
    const { integrated, peak } = meter.result();
    return { loudness: integrated === null ? null : round(integrated, 100), peak: round(peak, 1e5) };
  } catch (e) {
    killAll();
    await rm(t.pcm, { force: true });
    throw e;
  }
}
