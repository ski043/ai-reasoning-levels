// Turns finished chunks and sound into the file people download.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SAMPLE_RATE } from '@shared/audio/index';
import { withIntro, type Chapter } from '@shared/chapters';
import { toRate } from '@shared/timing';
import { syncPath } from '../files';
import { run, track } from '../ffmpeg';
import { cancelled, WorkerFailure } from './worker';

export interface FinalJob {
  /** Everything lies in here. ffmpeg works in this folder and only gets names, because it gives signs such as # and ? in the path of a list a meaning. */
  folder: string;
  /** Names of the chunks, of the sound, and of the finished file. */
  chunks: string[];
  sound: string;
  out: string;
  /** Seconds. */
  duration: number;
  frames: number;
  width: number; height: number; fps: number;
  /** Title and chapters, see infoText(). */
  info: string;
}

/** A name that nobody else writes to: a helper of a killed server may still be busy with its own file. */
export const tempName = () => `${randomBytes(6).toString('hex')}.tmp`;

/** Joins everything without encoding it again. false: the result is not what it should be, so nothing was kept. */
export async function makeFinal(j: FinalJob, signal: AbortSignal, onPart: (part: number) => void): Promise<boolean> {
  const temp = tempName(), units = toRate(j.fps).num, list = await writeList(j.folder, j.chunks), info = await writeInfo(j.folder, j.info);
  await ffmpegIn(j.folder, [
    ...list, '-i', j.sound, '-f', 'ffmetadata', '-i', info,
    '-map', '0:v:0', '-map', '1:a:0', '-map_metadata', '2', '-map_chapters', '2', '-c', 'copy',
    // The length of each track is written in units of the movie, so both have to fit in there exactly.
    '-video_track_timescale', String(units), '-movie_timescale', String(commonMultiple(units, SAMPLE_RATE)), '-movflags', '+faststart', '-f', 'mp4', temp,
  ], signal, (seconds) => onPart(Math.min(1, seconds / j.duration)));
  if (!(await isRight(join(j.folder, temp), j))) { await rm(join(j.folder, temp), { force: true }); return false; }
  await giveName(j.folder, temp, j.out, signal);
  return true;
}

/** Arguments that read the chunks as one video. */
export async function writeList(folder: string, chunks: string[]): Promise<string[]> {
  await writeFile(join(folder, 'chunks.txt'), ['ffconcat version 1.0', ...chunks.map((c) => `file ${c}`)].join('\n'));
  return ['-f', 'concat', '-safe', '0', '-i', 'chunks.txt'];
}
export async function writeInfo(folder: string, text: string): Promise<string> {
  await writeFile(join(folder, 'info.txt'), text);
  return 'info.txt';
}

/** Only a complete file that is safely on the disk gets its final name. */
export async function giveName(folder: string, temp: string, name: string, signal: AbortSignal): Promise<void> {
  await syncPath(join(folder, temp));
  if (signal.aborted) throw cancelled();
  await rename(join(folder, temp), join(folder, name));
  await syncPath(folder);
}

/** Pictures in a file, or 0 when it cannot be read. */
export async function framesIn(path: string): Promise<number> {
  const { streams } = await probe(path);
  return Number(streams?.[0]?.nb_frames) || 0;
}

function commonMultiple(a: number, b: number): number {
  let [x, y] = [a, b];
  while (y) [x, y] = [y, x % y];
  return (a / x) * b;
}

/** Title and chapters the way ffmpeg reads them. The chapters are those of the list for the description. */
export function infoText(title: string, chapters: Chapter[], duration: number): string {
  const text = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/[=;#\\]/g, '\\$&');
  const lines = [';FFMETADATA1', `title=${text(title)}`], ms = (t: number) => Math.round(t * 1000);
  withIntro(chapters).forEach((c, i, all) => {
    // The first one always begins with the video: the chapter track of an MP4 cannot begin later.
    lines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${i ? ms(c.t) : 0}`, `END=${ms(all[i + 1]?.t ?? duration)}`, `title=${text(c.name)}`);
  });
  return `${lines.join('\n')}\n`;
}

interface Probe { streams?: { codec_type: string; nb_frames?: string; width?: number; height?: number; duration?: string }[] }
async function probe(path: string): Promise<Probe> {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,nb_frames,width,height,duration', '-of', 'json', path], { timeout: 120_000 });
  try { return JSON.parse(r.stdout.toString()) as Probe; } catch { return {}; }
}

async function isRight(path: string, j: FinalJob): Promise<boolean> {
  const { streams = [] } = await probe(path);
  const video = streams.find((s) => s.codec_type === 'video'), audio = streams.find((s) => s.codec_type === 'audio');
  const long = (s: { duration?: string } | undefined) => Math.abs(Number(s?.duration) - j.duration) < 0.05;
  return Number(video?.nb_frames) === j.frames && video?.width === j.width && video.height === j.height && long(video) && long(audio);
}

/** Runs ffmpeg in a folder. `onSeconds`: how much of the result is there. */
export function ffmpegIn(folder: string, args: string[], signal: AbortSignal, onSeconds: (t: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const c = track(spawn('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', ...args], { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'] }));
    const stop = () => c.kill('SIGKILL');
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    let log = '';
    c.stderr.on('data', (b: Buffer) => { log = (log + b.toString()).slice(-4000); });
    c.stdout.on('data', (b: Buffer) => { const us = Number(/out_time_us=(\d+)(?![\s\S]*out_time_us)/.exec(b.toString())?.[1]); if (us) onSeconds(us / 1e6); });
    c.once('error', reject);
    c.once('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) reject(cancelled());
      else if (code === 0) resolve();
      else reject(new WorkerFailure({ detail: `ffmpeg ended with code ${code}: ${log}`, code: /no space left/i.test(log) ? 'ENOSPC' : undefined }));
    });
  });
}
