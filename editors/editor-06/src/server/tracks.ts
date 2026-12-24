// Files with several sound tracks: which of them make up the sound of the file. Runs only inside media-worker.
//
// Screen recorders and cameras write tracks in two ways. Either each holds something of its own (microphone, game), and
// then all are needed. Or one of them is the finished mix and the others are parts of it, or copies, and then adding
// them would make those parts twice as loud. What is a part of what shows in the sound itself: if b is contained in a,
// then a follows b with about the same strength, whatever else a contains.
import { spawn } from 'node:child_process';
import { track as watch, zeroSound, type AudioInfo, type AudioTrack } from './ffmpeg';

/** Enough to compare tracks by. */
const RATE = 4000;
/** Mean level below which a track counts as empty, about -80 dB. */
const EMPTY = 1e-4;
/** `a` contains `b` if at least this much of b's strength is found in it ... */
const CONTAINED = 0.7;
/** ... and if this is more than chance: the correlation of the two. */
const CHANCE = 0.02;

/** The tracks to be mixed, at least one. */
export async function tracksOfSound(path: string, audio: AudioInfo, duration: number): Promise<AudioTrack[]> {
  const all: AudioTrack[] = [audio, ...(audio.more ?? [])];
  if (all.length === 1) return all;
  const { products, count } = await compare(path, audio, all, duration);
  return choose(products, count).map((i) => all[i]);
}

/** Which tracks to mix, from the sums of the products of their samples: products[a][b] over `count` samples. */
export function choose(products: number[][], count: number): number[] {
  const energy = (i: number) => products[i][i], loudness = (i: number) => Math.round(10 * Math.log10(energy(i)));
  const heard = products.map((_, i) => i).filter((i) => Math.sqrt(energy(i) / Math.max(1, count)) > EMPTY);
  const contains = (a: number, b: number) => {
    const shared = Math.abs(products[a][b]);
    return shared >= CONTAINED * energy(b) && shared >= CHANCE * Math.sqrt(energy(a) * energy(b));
  };
  // A mix is louder than each of its parts. Of equal ones the first in the file counts.
  const kept: number[] = [];
  for (const i of heard.sort((a, b) => loudness(b) - loudness(a) || a - b)) if (!kept.some((k) => contains(k, i))) kept.push(i);
  return kept.length ? kept.sort((a, b) => a - b) : [0];
}

async function compare(path: string, audio: AudioInfo, tracks: AudioTrack[], duration: number): Promise<{ products: number[][]; count: number }> {
  const n = tracks.length, products = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const each = tracks.map((t, i) => `[0:${t.index}]${zeroSound(audio.start)}aresample=${RATE}:async=1:first_pts=0,aformat=sample_fmts=flt:channel_layouts=mono,highpass=f=80,apad[t${i}]`);
  const child = watch(spawn('ffmpeg', [
    '-v', 'error', '-nostdin', '-max_error_rate', '1', ...(audio.start > 0 ? ['-copyts'] : []), '-i', path,
    '-filter_complex', `${each.join(';')};${tracks.map((_, i) => `[t${i}]`).join('')}amerge=inputs=${n}[out]`, '-map', '[out]', '-t', String(duration), '-f', 'f32le', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'ignore'] }));
  const failed = new Promise<never>((_, reject) => child.once('error', reject));
  failed.catch(() => {});
  const frame = 4 * n;
  let rest: Buffer = Buffer.alloc(0), count = 0;
  const read = async () => {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      const bytes = rest.length ? Buffer.concat([rest, chunk]) : chunk, frames = Math.floor(bytes.length / frame);
      const s = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + frames * frame));
      for (let at = 0; at < s.length; at += n) for (let a = 0; a < n; a++) for (let b = a; b < n; b++) products[a][b] += s[at + a] * s[at + b];
      count += frames;
      rest = bytes.subarray(frames * frame);
    }
  };
  await Promise.race([read(), failed]);
  for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) products[a][b] = products[b][a];
  return { products, count };
}
