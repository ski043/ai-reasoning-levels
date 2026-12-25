// ffmpeg has no decoder for animated WebP. The frames are decoded and composed here and
// written as an animated PNG (a single frame as a plain PNG), which everything else reads.
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { FF_QUIET, spawnTracked } from '../ffmpeg.ts';
import { MediaError } from './probe.ts';

interface Frame {
  x: number;
  y: number;
  duration: number;
  blend: boolean;
  clear: boolean;
  width: number;
  height: number;
  /** a complete still WebP holding only this frame */
  file: Buffer;
}

const MAX_SIDE = 4096;
const MAX_FRAMES = 1500;

function chunk(id: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(id, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length & 1)]);
}

function chunks(b: Buffer, from: number): { id: string; data: Buffer }[] {
  const out: { id: string; data: Buffer }[] = [];
  for (let pos = from; pos + 8 <= b.length;) {
    const size = b.readUInt32LE(pos + 4);
    out.push({ id: b.toString('latin1', pos, pos + 4), data: b.subarray(pos + 8, pos + 8 + size) });
    pos += 8 + size + (size & 1);
  }
  return out;
}

function parse(b: Buffer): { width: number; height: number; frames: Frame[] } {
  const top = chunks(b, 12);
  const header = top.find((c) => c.id === 'VP8X')?.data;
  if (!header || header.length < 10) throw new MediaError('This picture could not be decoded.');
  const width = header.readUIntLE(4, 3) + 1, height = header.readUIntLE(7, 3) + 1;
  const frames = top.filter((c) => c.id === 'ANMF' && c.data.length > 16).map(({ data }) => {
    const w = data.readUIntLE(6, 3) + 1, h = data.readUIntLE(9, 3) + 1;
    const parts = chunks(data, 16).filter((c) => c.id === 'ALPH' || c.id === 'VP8 ' || c.id === 'VP8L');
    const extended: Buffer[] = [];
    if (parts.some((p) => p.id === 'ALPH')) {
      const x = Buffer.alloc(10);
      x[0] = 0x10;
      x.writeUIntLE(w - 1, 4, 3);
      x.writeUIntLE(h - 1, 7, 3);
      extended.push(chunk('VP8X', x));
    }
    const body = Buffer.concat([Buffer.from('WEBP'), ...extended, ...parts.map((p) => chunk(p.id, p.data))]);
    return {
      x: data.readUIntLE(0, 3) * 2, y: data.readUIntLE(3, 3) * 2, width: w, height: h,
      duration: data.readUIntLE(12, 3) || 100, blend: !(data[15] & 2), clear: !!(data[15] & 1),
      file: chunk('RIFF', body),
    };
  });
  return { width, height, frames };
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export async function webpToPng(file: string, outDir: string): Promise<string> {
  const { width, height, frames } = parse(await readFile(file));
  if (!frames.length || frames.length > MAX_FRAMES) throw new MediaError('This animated picture could not be decoded.');
  if (width > MAX_SIDE || height > MAX_SIDE) throw new MediaError(`Animated WebP pictures can be at most ${MAX_SIDE} pixels per side.`);

  const total = frames.reduce((n, f) => n + f.duration, 0);
  // a constant rate that hits every frame change, within reason
  let rate = Math.min(50, 1000 / frames.reduce((g, f) => gcd(f.duration, g), 0));
  rate = Math.max(1, Math.min(rate, (MAX_FRAMES * 1000) / total));
  const count = frames.length === 1 ? 1 : Math.max(2, Math.round((total / 1000) * rate));
  const out = path.join(outDir, count === 1 ? 'decoded.png' : 'decoded.apng');

  const child = spawnTracked('ffmpeg', [
    ...FF_QUIET, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', rate.toFixed(4), '-i', 'pipe:0',
    ...(count === 1 ? ['-frames:v', '1', '-update', '1'] : ['-f', 'apng', '-plays', '0']), out,
  ], { stdio: ['pipe', 'ignore', 'ignore'] });
  const closed = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  child.stdin!.on('error', () => {});

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  let index = 0;
  let until = 0; // ms at which the composed frame stops showing
  let picture: Buffer | null = null;
  try {
    for (let n = 0; n < count; n++) {
      const t = (n * 1000) / rate;
      while (index < frames.length && (picture === null || t >= until - 0.5)) {
        const previous = index > 0 ? frames[index - 1] : null;
        if (previous?.clear) ctx.clearRect(previous.x, previous.y, previous.width, previous.height);
        const f = frames[index++];
        const image = await loadImage(f.file);
        if (!f.blend) ctx.clearRect(f.x, f.y, f.width, f.height);
        ctx.drawImage(image, f.x, f.y);
        picture = Buffer.from(ctx.getImageData(0, 0, width, height).data);
        until += f.duration;
      }
      if (child.stdin!.destroyed) break;
      if (!child.stdin!.write(picture!)) await Promise.race([once(child.stdin!, 'drain'), closed]);
    }
  } catch {
    child.kill('SIGKILL');
    throw new MediaError('This animated picture could not be decoded.');
  }
  child.stdin!.end();
  if ((await closed) !== 0) throw new MediaError('This animated picture could not be decoded.');
  return out;
}
