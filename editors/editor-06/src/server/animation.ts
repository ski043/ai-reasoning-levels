// Animated WebP as animated PNG, which ffmpeg can read. Runs only inside media-worker.
//
// Both formats build a picture in the same way: each frame covers a part of it, is blended with what is there or replaces
// it, and is cleared away afterwards or stays. So every frame is copied one to one: Skia opens it as a still WebP and
// writes it as PNG, and its place, its time and what happens to it go into the header of the frame.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

interface Frame { x: number; y: number; w: number; h: number; ms: number; clear: boolean; replace: boolean; /** Its own chunks, as they stand in the file. */ body: Buffer }
interface Animation { w: number; h: number; profile: Buffer | null; frames: Frame[] }

/** Frames that are to be shown for no time at all are shown this long, as browsers do. */
const DEFAULT_MS = 100, TOO_SHORT = 10;
const LARGEST = 100e6;

/** `count` 1: it does not move, and nothing is written. */
export async function unpackAnimatedWebp(input: string, output: string): Promise<{ count: number }> {
  const film = parse(await readFile(input));
  if (film.w * film.h > LARGEST) throw new Error('too large');
  if (film.frames.length < 2) return { count: film.frames.length };
  const out = createWriteStream(output, { flush: true });
  const failed = new Promise<never>((_, reject) => out.once('error', reject));
  failed.catch(() => {});
  let sequence = 0;
  const write = async (type: string, data: Buffer) => { if (!out.write(chunk(type, data))) await Promise.race([once(out, 'drain'), failed]); };
  out.write(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
  for (const [i, frame] of film.frames.entries()) {
    // The first frame of an animated PNG has to cover everything.
    const whole = i === 0, at = whole ? { x: 0, y: 0, w: film.w, h: film.h } : frame;
    const png = chunksOf(await toPng(film, frame, whole));
    if (whole) { await write('IHDR', png.find((c) => c.type === 'IHDR')!.data); await write('acTL', numbers([film.frames.length, 0])); }
    await write('fcTL', Buffer.concat([numbers([sequence++, at.w, at.h, at.x, at.y]), fraction(frame.ms), Buffer.from([frame.clear ? 1 : 0, frame.replace || whole ? 0 : 1])]));
    for (const { data } of png.filter((c) => c.type === 'IDAT')) await (whole ? write('IDAT', data) : write('fdAT', Buffer.concat([numbers([sequence++]), data])));
  }
  await write('IEND', Buffer.alloc(0));
  out.end();
  await Promise.race([once(out, 'close'), failed]);
  return { count: film.frames.length };
}

async function toPng(film: Animation, frame: Frame, whole: boolean): Promise<Buffer> {
  const image = await loadImage(still(frame, film.profile));
  if (image.width !== frame.w || image.height !== frame.h) throw new Error('a frame has the wrong size');
  const canvas = whole ? createCanvas(film.w, film.h) : createCanvas(frame.w, frame.h);
  canvas.getContext('2d').drawImage(image, whole ? frame.x : 0, whole ? frame.y : 0);
  return canvas.encode('png');
}

// ---------------------------------------------------------------- WebP

function* riff(b: Buffer, from: number): Generator<{ type: string; data: Buffer; raw: Buffer }> {
  for (let at = from; at + 8 <= b.length;) {
    const size = b.readUInt32LE(at + 4), end = at + 8 + size;
    // A file that was cut off keeps the frames that are complete.
    if (end > b.length) return;
    yield { type: b.toString('latin1', at, at + 4), data: b.subarray(at + 8, end), raw: b.subarray(at, end + (size & 1)) };
    at = end + (size & 1);
  }
}

function parse(b: Buffer): Animation {
  const film: Animation = { w: 0, h: 0, profile: null, frames: [] };
  for (const { type, data, raw } of riff(b, 12)) {
    if (type === 'VP8X' && data.length >= 10) { film.w = data.readUIntLE(4, 3) + 1; film.h = data.readUIntLE(7, 3) + 1; }
    if (type === 'ICCP') film.profile = raw;
    if (type !== 'ANMF' || data.length < 24) continue;
    const ms = data.readUIntLE(12, 3), flags = data[15];
    const frame: Frame = {
      x: data.readUIntLE(0, 3) * 2, y: data.readUIntLE(3, 3) * 2, w: data.readUIntLE(6, 3) + 1, h: data.readUIntLE(9, 3) + 1,
      ms: ms <= TOO_SHORT ? DEFAULT_MS : ms, clear: (flags & 1) !== 0, replace: (flags & 2) !== 0, body: data.subarray(16),
    };
    if (frame.x + frame.w > film.w || frame.y + frame.h > film.h) throw new Error('a frame lies outside the picture');
    film.frames.push(frame);
  }
  if (!film.frames.length) throw new Error('no frames');
  return film;
}

/** A frame as a WebP file of its own. */
function still(f: Frame, profile: Buffer | null): Buffer {
  const parts = [...riff(f.body, 0)].filter((c) => ['ALPH', 'VP8 ', 'VP8L'].includes(c.type));
  const header = Buffer.alloc(18);
  header.write('VP8X', 0, 'latin1');
  header.writeUInt32LE(10, 4);
  // Alpha is only announced; Skia finds out by itself whether a VP8L picture uses it.
  header[8] = (parts.some((c) => c.type !== 'VP8 ') ? 0x10 : 0) | (profile ? 0x20 : 0);
  header.writeUIntLE(f.w - 1, 12, 3);
  header.writeUIntLE(f.h - 1, 15, 3);
  const body = Buffer.concat([Buffer.from('WEBP'), header, ...(profile ? [padded(profile)] : []), ...parts.map((c) => padded(c.raw))]);
  const start = Buffer.from('RIFF\0\0\0\0', 'latin1');
  start.writeUInt32LE(body.length, 4);
  return Buffer.concat([start, body]);
}
const padded = (b: Buffer) => (b.length & 1 ? Buffer.concat([b, Buffer.alloc(1)]) : b);

// ---------------------------------------------------------------- PNG

const numbers = (list: number[]) => { const b = Buffer.alloc(4 * list.length); list.forEach((n, i) => b.writeUInt32BE(n, 4 * i)); return b; };

/** Milliseconds as a fraction of a second made of two 16 bit numbers. */
function fraction(ms: number): Buffer {
  const parts = ms > 0xffff ? 10 : 1000, b = Buffer.alloc(4);
  b.writeUInt16BE(Math.min(0xffff, Math.round((ms * parts) / 1000)), 0);
  b.writeUInt16BE(parts, 2);
  return b;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  return Buffer.concat([numbers([data.length]), body, numbers([crc32(body)])]);
}

function chunksOf(png: Buffer): { type: string; data: Buffer }[] {
  const out: { type: string; data: Buffer }[] = [];
  for (let at = 8; at < png.length;) { const n = png.readUInt32BE(at); out.push({ type: png.toString('latin1', at + 4, at + 8), data: png.subarray(at + 8, at + 8 + n) }); at += 12 + n; }
  return out;
}
