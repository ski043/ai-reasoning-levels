// Child process that mixes the sound of one export into a file, and then ends.
import { once } from 'node:events';
import { open, rename, rm } from 'node:fs/promises';
import { constants, setPriority } from 'node:os';
import { dbToGain, LoudnessMeter, Mixer, SAMPLE_RATE, type Loudness } from '@shared/audio/index';
import { compileProject } from '@shared/timing';
import { killAll } from '../ffmpeg';
import { Leveller } from './level';
import { connectFfmpeg } from './loopback';
import { PcmFiles } from './pcm';
import { SOUND_QUALITY } from './plan';
import type { FromSoundWorker, SoundJob, WorkerError } from './protocol';

/** Apple's encoder for AAC is closer to the original at the same size, but only Macs have it. */
const ENCODERS: Record<SoundJob['format'], string[]> = { m4a: ['aac_at', 'aac'], mp3: ['libmp3lame'], wav: ['pcm_s16le'] };
/** Samples that are mixed in one go. */
const PART = SAMPLE_RATE / 2;
const TELL_EVERY = 200;
/** Making something louder than this would mostly bring up its noise. */
const MOST_GAIN = dbToGain(30);
/** Good enough, in LU. Where the limiter has to work a lot, the first gain is a little too small. */
const CLOSE = 0.2, CORRECTIONS = 2;
/** The limiter has nothing to do when no sample is higher than this. */
const QUIET_PEAK = 0.5;

const leave = () => { killAll(); process.exit(0); };
process.once('disconnect', leave);
try { setPriority(constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed here */ }

const send = (m: FromSoundWorker) => new Promise<void>((resolve) => { if (process.connected) process.send!(m, () => resolve()); else resolve(); });
let told = 0;
const tell = (part: number) => { if (Date.now() - told > TELL_EVERY) { told = Date.now(); void send({ type: 'progress', part }); } };

type Listener = (left: Float32Array, right: Float32Array) => Promise<void> | void;

/** Mixes the exported part from beginning to end. `onPart`: 0..1 */
async function play({ scenario: { project, media }, pcm: files, from, count }: SoundJob, level: Leveller | null, listen: Listener, onPart: (part: number) => void): Promise<void> {
  const mixer = new Mixer(compileProject(project), (id) => media[id]?.item), pcm = new PcmFiles(files);
  const left = new Float32Array(PART), right = new Float32Array(PART);
  try {
    for (let done = 0; done < count;) {
      const n = Math.min(PART, count - done);
      mixer.render(from + done, n, pcm, left, right);
      const l = left.subarray(0, n), r = right.subarray(0, n);
      await listen(...(level?.process(l, r) ?? [l, r]));
      done += n;
      onPart(done / count);
    }
    if (level) await listen(...level.finish());
  } finally { pcm.close(); }
}

async function measure(job: SoundJob, level: Leveller | null, onPart: (part: number) => void): Promise<Loudness> {
  const meter = new LoudnessMeter();
  await play(job, level, (left, right) => meter.pushFloat(left, right), onPart);
  return meter.result();
}

/** The gain that brings the sound to the wanted loudness. null: leave it as it is. */
async function gainFor(job: SoundJob, onPart: (part: number) => void): Promise<number | null> {
  if (job.loudness === null) return null;
  const { integrated, peak } = await measure(job, null, (part) => onPart(part / 2));
  if (integrated === null) return null;
  let gain = Math.min(MOST_GAIN, dbToGain(job.loudness - integrated));
  for (let i = 0; i < CORRECTIONS && gain * peak > QUIET_PEAK; i++) {
    const got = await measure(job, new Leveller(gain), (part) => onPart((2 + i + part) / (2 + CORRECTIONS)));
    const missing = job.loudness - (got.integrated ?? job.loudness);
    if (missing < CLOSE || gain === MOST_GAIN) break;
    gain = Math.min(MOST_GAIN, gain * dbToGain(missing));
  }
  return gain;
}

function encoderArgs(job: SoundJob, encoder: string, url: string, out: string): string[] {
  const { format, quality, count, info } = job;
  const container: Record<SoundJob['format'], string[]> = {
    // Encoders send a little more than they were given. The last packet ends with the picture.
    m4a: ['-bsf:a', `noise=drop='gte(pts,${count})',setts=duration='min(DURATION,${count}-PTS)'`, '-movie_timescale', String(SAMPLE_RATE), '-f', 'mp4'],
    mp3: ['-id3v2_version', '3', '-f', 'mp3'],
    // Longer than six hours no longer fits into an ordinary WAV.
    wav: ['-rf64', 'auto', '-f', 'wav'],
  };
  return [
    '-v', 'error', '-nostdin', '-y', '-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ch_layout', 'stereo', '-i', url,
    ...(info === null ? [] : ['-f', 'ffmetadata', '-i', info, '-map', '0:a', '-map_metadata', '1', '-map_chapters', '1']),
    '-c:a', encoder, ...SOUND_QUALITY[format][quality], ...container[format], out,
  ];
}

async function encode(job: SoundJob, encoder: string, gain: number | null, onPart: (part: number) => void): Promise<void> {
  const temp = `${job.out}.${process.pid}.tmp`;
  try {
    const { socket, ended, log } = await connectFfmpeg((url) => encoderArgs(job, encoder, url, temp));
    const failure = (code: number | null) => Object.assign(new Error(`The sound encoder ${encoder} ended with code ${code}: ${log()}`), /no space left/i.test(log()) ? { code: 'ENOSPC' } : {});
    let over = false;
    void ended.then(() => { over = true; });
    await play(job, gain === null ? null : new Leveller(gain), async (left, right) => {
      if (over) throw failure(await ended);
      const both = new Float32Array(left.length * 2);
      for (let i = 0; i < left.length; i++) { both[2 * i] = left[i]; both[2 * i + 1] = right[i]; }
      if (!socket.write(new Uint8Array(both.buffer))) await Promise.race([once(socket, 'drain'), ended]);
    }, onPart);
    socket.end();
    const code = await ended;
    if (code !== 0) throw failure(code);
    const file = await open(temp, 'r');
    try { await file.sync(); } finally { await file.close(); }
    await rename(temp, job.out);
  } finally { await rm(temp, { force: true }); }
}

function describe(e: NodeJS.ErrnoException, { format }: SoundJob): WorkerError {
  const missing = /unknown encoder/i.test(e.message);
  return { detail: e.stack ?? String(e), code: e.code, ...(missing && { message: `The ffmpeg on the computer that runs Rushes cannot write ${format.toUpperCase()} files. Choose another format.` }) };
}

process.once('message', async (job: SoundJob) => {
  let problem: NodeJS.ErrnoException | null = null;
  try {
    const gain = await gainFor(job, (part) => tell(part / 2)), before = job.loudness === null ? 0 : 0.5;
    for (const encoder of ENCODERS[job.format]) {
      try { await encode(job, encoder, gain, (part) => tell(before + (1 - before) * part)); problem = null; break; } catch (e) { problem = e as NodeJS.ErrnoException; }
      if (problem.code === 'ENOSPC') break;
    }
  } catch (e) { problem = e as NodeJS.ErrnoException; }
  await send(problem ? { type: 'failed', error: describe(problem, job) } : { type: 'done' });
  leave();
});
