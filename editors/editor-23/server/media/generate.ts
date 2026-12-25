// Things the server makes without an upload: the built-in sound effects and music
// beds (48 kHz stereo WAV) and solid or gradient colour mattes (PNG).
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { crc32, deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { readColor } from '../../shared/color.ts';
import { SFX } from '../../shared/sfx.ts';
import type { GenerateSpec, GeneratedFile } from '../types.ts';

/** a request that cannot be made; `status` is the HTTP status that fits */
export class GenerateError extends Error {
  status = 400;
}

// ---------------------------------------------------------------- sound

/** the sound as a WAV file, synthesised on this thread */
export async function renderSound(sound: string): Promise<Buffer> {
  const [{ EFFECTS }, { MUSIC }, { wav }] = await Promise.all([import('./generate-sfx.ts'), import('./generate-music.ts'), import('./generate-dsp.ts')]);
  const make = EFFECTS[sound] ?? MUSIC[sound];
  if (!make) throw new GenerateError(`Unknown sound "${sound}"`);
  return wav(make());
}

// ---------------------------------------------------------------- colour

export type Rgba = [number, number, number, number];

/** any colour a browser accepts, as bytes */
export function parseColor(input: unknown): Rgba {
  const c = readColor(input);
  if (!c) throw new GenerateError(`"${String(input)}" is not a colour`);
  return c.map((v) => Math.round(v * 255)) as Rgba;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(data, crc32(head.subarray(4))) >>> 0, 0);
  return Buffer.concat([head, data, tail]);
}

/** 8x8 ordered dither, thresholds spread over -0.5..0.5 */
const BAYER = (() => {
  let m = [[0]];
  while (m.length < 8) {
    const n = m.length;
    m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * m[y % n][x % n] + [[0, 2], [3, 1]][(y / n) | 0][(x / n) | 0]));
  }
  return m.map((row) => row.map((v) => (v + 0.5) / 64 - 0.5));
})();

/**
 * A matte as PNG. `angle` follows CSS linear-gradient: 0 runs upwards, 90 to the
 * right, 180 (the default) downwards. Gradients are dithered so they do not band,
 * and blended with premultiplied alpha, so fading to transparent keeps the colour.
 */
export async function mattePng(width: number, height: number, from: Rgba, to: Rgba | null = null, angle = 180): Promise<Buffer> {
  const alpha = from[3] < 255 || (to !== null && to[3] < 255);
  const channels = alpha ? 4 : 3;
  const stride = width * channels + 1;
  const raw = Buffer.alloc(stride * height);

  // the colours along the gradient line
  const STEPS = to ? 4096 : 1;
  const table = new Float32Array(STEPS * 4);
  for (let i = 0; i < STEPS; i++) {
    const t = to ? i / (STEPS - 1) : 0;
    const end = to ?? from;
    const a = from[3] + (end[3] - from[3]) * t;
    for (let c = 0; c < 3; c++) {
      const premultiplied = from[c] * from[3] * (1 - t) + end[c] * end[3] * t;
      // a fully transparent stop has no colour of its own
      table[i * 4 + c] = a > 0 ? premultiplied / a : from[c] * (1 - t) + end[c] * t;
    }
    table[i * 4 + 3] = a;
  }

  const radians = (angle * Math.PI) / 180;
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);
  const span = Math.abs(width * dx) + Math.abs(height * dy);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    if (!to && y > 0) {
      raw.copy(raw, row, 0, stride);
      continue;
    }
    for (let x = 0; x < width; x++) {
      const at = row + 1 + x * channels;
      let step = 0;
      if (to) {
        const t = ((x + 0.5 - width / 2) * dx + (y + 0.5 - height / 2) * dy) / span + 0.5;
        step = t <= 0 ? 0 : t >= 1 ? STEPS - 1 : Math.round(t * (STEPS - 1));
      }
      const dither = to ? BAYER[y & 7][x & 7] : 0;
      for (let c = 0; c < channels; c++) {
        const v = table[step * 4 + c] + dither;
        raw[at + c] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
      }
    }
  }
  // "Up" filter: rows that repeat the one above become zeros
  for (let y = height - 1; y > 0; y--) {
    const row = y * stride;
    raw[row] = 2;
    for (let i = 1; i < stride; i++) raw[row + i] = (raw[row + i] - raw[row - stride + i]) & 255;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  const pixels = await promisify(deflate)(raw, { level: 6 });
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- off the server thread

// Music beds and large frames take a second of solid computing: this file doubles
// as the worker that does it, so requests keep being answered meanwhile.
const WORKER_TASK = 'reelsmith-generate';

type Job = { sound: string } | { matte: [width: number, height: number, from: Rgba, to: Rgba | null, angle: number] };

const make = (job: Job): Promise<Buffer> => ('sound' in job ? renderSound(job.sound) : mattePng(...job.matte));

if (!isMainThread && workerData?.task === WORKER_TASK) {
  make(workerData.job as Job).then(
    (data) => parentPort!.postMessage({ data }),
    (error) => parentPort!.postMessage({ error: String(error.message ?? error) }),
  );
}

function inWorker(job: Job): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { task: WORKER_TASK, job } });
    worker.once('message', (message: { data?: Uint8Array; error?: string }) => (message.data ? resolve(message.data) : reject(new Error(message.error))));
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`Generating stopped unexpectedly (${code})`)));
  });
}

const hexName = (c: Rgba) => '#' + c.slice(0, c[3] < 255 ? 4 : 3).map((v) => v.toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- entry point

export async function generateAsset(spec: GenerateSpec, outDir: string): Promise<GeneratedFile> {
  if (!spec || typeof spec !== 'object') throw new GenerateError('Nothing to generate');
  let data: Uint8Array;
  let name: string;
  let extension: string;
  if (spec.kind === 'sfx') {
    const sound = SFX.find((s) => s.id === spec.sound);
    if (!sound) throw new GenerateError(`Unknown sound "${spec.sound}"`);
    data = await inWorker({ sound: sound.id });
    name = sound.label.replace(/\s*\([^)]*\)$/, '');
    extension = 'wav';
  } else if (spec.kind === 'color') {
    const { width, height, angle = 180 } = spec;
    for (const [what, value] of [['width', width], ['height', height]] as const) {
      if (!Number.isInteger(value) || value < 16 || value > 7680) throw new GenerateError(`The ${what} must be a whole number from 16 to 7680`);
    }
    if (!Number.isFinite(angle)) throw new GenerateError('The angle must be a number');
    const from = parseColor(spec.color);
    const to = spec.color2 === undefined || spec.color2 === null || spec.color2 === '' ? null : parseColor(spec.color2);
    data = width * height > 2_500_000 ? await inWorker({ matte: [width, height, from, to, angle] }) : await mattePng(width, height, from, to, angle);
    name = to ? `Gradient ${hexName(from)} to ${hexName(to)}` : `Color ${hexName(from)}`;
    extension = 'png';
  } else {
    throw new GenerateError('Unknown kind of thing to generate');
  }
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `${randomUUID()}.${extension}`);
  await writeFile(file, data);
  return { path: file, name: `${name}.${extension}` };
}
