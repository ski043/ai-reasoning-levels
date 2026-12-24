// Plays all built-in music and effects and saves them, with a list, into assets/sounds.
// Usage: node scripts/sounds/make.ts [folder] [part of an id …]
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { dbToGain, RATE, type Stereo } from '../../shared/audio/dsp.ts';
import type { BuiltInSound } from '../../server/sounds.ts';
import { EFFECTS } from './effects.ts';
import { PIECES } from './pieces/index.ts';
import { finish, loudness, Song } from './song.ts';
import { filter } from './space.ts';
import { Dice } from './synth.ts';

const round = (v: number, digits = 3): number => Math.round(v * 10 ** digits) / 10 ** digits;

/** Loudness over time in a few steps, for the small picture in the list. */
function wave(b: Stereo, steps = 48): number[] {
  const size = b.l.length / steps;
  const levels = Array.from({ length: steps }, (_, k) => {
    let sum = 0;
    const from = Math.floor(k * size);
    const to = Math.floor((k + 1) * size);
    for (let i = from; i < to; i++) sum += b.l[i] ** 2 + b.r[i] ** 2;
    return Math.sqrt(sum / Math.max(1, to - from));
  });
  const top = Math.max(...levels, 1e-6);
  return levels.map((v) => round(Math.sqrt(v / top), 2));
}

/** The encoder of macOS sounds better at the same size. */
const encoder = execFileSync('ffmpeg', ['-v', 'error', '-encoders']).includes('aac_at') ? 'aac_at' : 'aac';

function save(b: Stereo, file: string, music: boolean): Promise<void> {
  const raw = new Float32Array(b.l.length * 2);
  for (let i = 0; i < b.l.length; i++) { raw[i * 2] = b.l[i]; raw[i * 2 + 1] = b.r[i]; }
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', encoder, '-b:a', music ? '128k' : '160k', '-map_metadata', '-1', '-fflags', '+bitexact', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}`))));
    child.stdin.end(Buffer.from(raw.buffer));
  });
}

async function make(id: string, folder: string): Promise<BuiltInSound> {
  const file = path.join(folder, `${id}.m4a`);
  const piece = PIECES.find((p) => p.id === id);
  if (piece) {
    const bar = piece.bar ?? 4;
    const song = new Song({ bpm: piece.bpm, beats: piece.bars * bar, ...piece.song });
    piece.write(song);
    const b = finish(song.mix(), piece.finish);
    await save(b, file, true);
    return { id, name: piece.name, kind: 'music', group: piece.group, duration: round(b.l.length / RATE), bpm: piece.bpm, bar, parts: piece.joints.map((k) => round(song.seconds(k * bar), 4)), wave: wave(b) };
  }
  const effect = EFFECTS.find((e) => e.id === id)!;
  const b = effect.make(new Dice([...id].reduce((s, c) => s * 31 + c.charCodeAt(0), 7) % 100003));
  // Pulses that are not symmetric push the whole sound to one side.
  filter(b, 'highpass', 24);
  let peak = 0;
  for (const x of [b.l, b.r]) for (const v of x) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(0.84 / Math.max(peak, 1e-6), dbToGain((effect.loud ?? -16) - loudness(b)));
  for (const x of [b.l, b.r]) for (let i = 0; i < x.length; i++) x[i] *= gain;
  await save(b, file, false);
  return { id, name: effect.name, kind: 'effect', group: effect.group, duration: round(b.l.length / RATE), wave: wave(b) };
}

if (isMainThread) {
  const [folder = path.resolve(import.meta.dirname, '../../assets/sounds'), ...some] = process.argv.slice(2);
  mkdirSync(folder, { recursive: true });
  const list = path.join(folder, 'index.json');
  const known: BuiltInSound[] = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) as BuiltInSound[] : [];
  const all = [...PIECES, ...EFFECTS].map((x) => x.id);
  const queue = all.filter((id) => some.length === 0 || some.some((s) => id.includes(s)));
  const done = new Map(known.map((s) => [s.id, s]));
  await Promise.all(Array.from({ length: Math.min(queue.length, Math.max(2, Math.floor(os.availableParallelism() / 2))) }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const sound = await new Promise<BuiltInSound>((resolve, reject) => {
        const worker = new Worker(import.meta.filename, { workerData: { id, folder } });
        worker.on('message', resolve);
        worker.on('error', reject);
      });
      done.set(sound.id, sound);
    }
  }));
  const result = all.flatMap((id) => done.get(id) ?? []);
  writeFileSync(list, `[\n${result.map((s) => `  ${JSON.stringify(s)}`).join(',\n')}\n]\n`);
  console.log(`${result.length} sounds in ${folder}`);
} else {
  const { id, folder } = workerData as { id: string; folder: string };
  parentPort!.postMessage(await make(id, folder));
}
