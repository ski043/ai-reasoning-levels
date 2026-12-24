// Makes one chunk of the finished picture. Every chunk starts with a keyframe and refers to nothing outside itself, so
// chunks can be joined without encoding them again.
import { rm } from 'node:fs/promises';
import type { Rate } from '@shared/timing';
import type { Frame } from './frames';
import { hardwareArgs } from './hardware';
import { connectFfmpeg, EndedEarly, type Connected } from './loopback';
import { PICTURE_QUALITY } from './plan';
import type { ChunkTask } from './protocol';
import { yuvBytes } from './yuv';

/** BT.709, limited range, written into the file so that players show the right colours. */
const COLOURS = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
/** Code of the error when the encoder inside a Mac does not want to go on. */
export const HARDWARE_ENCODER = 'HARDWARE_ENCODER';
/** Bytes of pictures on their way to ffmpeg, but at least so many pictures. */
const IN_FLIGHT = 20e6, LEAST_IN_FLIGHT = 3;

export interface EncodeJob extends Pick<ChunkTask, 'encoder' | 'quality' | 'threads' | 'out'> { width: number; height: number; rate: Rate }

function x264Args({ quality, threads }: EncodeJob): string[] {
  const { preset, crf } = PICTURE_QUALITY[quality];
  return ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-threads', String(threads), '-bf', '2', '-x264-params', 'open-gop=0'];
}

function encoderArgs(j: EncodeJob, url: string): string[] {
  const { width, height, rate } = j, fps = rate.num / rate.den, units = String(rate.num);
  return [
    '-v', 'error', '-nostdin', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-video_size', `${width}x${height}`, '-framerate', `${rate.num}/${rate.den}`, ...COLOURS, '-i', url,
    '-an', ...(j.encoder === 'hardware' ? hardwareArgs(j.quality, { width, height, fps }) : x264Args(j)),
    // A keyframe every two seconds makes the finished file quick to jump around in.
    '-g', String(Math.max(1, Math.round(fps * 2))), ...COLOURS,
    // Both the pictures and the length of the file are counted in these units, so that the next chunk starts on time:
    // with one tick per 1/num second every frame has an exact time, also at 29.97.
    '-fps_mode', 'passthrough', '-video_track_timescale', units, '-movie_timescale', units, '-f', 'mp4', j.out,
  ];
}

/** What to report when ffmpeg has ended by itself. */
function failure(job: EncodeJob, text: string): Error {
  const code = /no space left/i.test(text) ? 'ENOSPC' : job.encoder === 'hardware' ? HARDWARE_ENCODER : undefined;
  return Object.assign(new Error(text), code && { code });
}

export class Encoder {
  readonly #most: number;
  #waiting = 0;
  #written = 0;
  #room: (() => void) | null = null;
  /** Once it has ended: null when it was killed. */
  #code: number | null | undefined;

  private constructor(private readonly ff: Connected, private readonly job: EncodeJob, private readonly onFrame: (written: number) => void) {
    this.#most = Math.max(LEAST_IN_FLIGHT, Math.floor(IN_FLIGHT / yuvBytes(job.width, job.height)));
    void ff.ended.then((code) => { this.#code = code; this.#room?.(); });
  }

  /** `onFrame` is called with the number of pictures ffmpeg has taken. */
  static async start(job: EncodeJob, onFrame: (written: number) => void): Promise<Encoder> {
    const ff = await connectFfmpeg((url) => encoderArgs(job, url)).catch((e) => { throw e instanceof EndedEarly ? failure(job, e.message) : e; });
    return new Encoder(ff, job, onFrame);
  }

  /** Sends a picture and waits while too many are on their way. The frame is dropped once it has been sent. */
  async write(frame: Frame): Promise<void> {
    while (this.#waiting >= this.#most && this.#code === undefined) await new Promise<void>((resolve) => { this.#room = resolve; });
    if (this.#code !== undefined) { frame.drop(); throw this.#failure(); }
    this.#waiting++;
    this.ff.socket.write(frame.bytes, (e) => {
      this.#waiting--;
      frame.drop();
      if (!e) this.onFrame(++this.#written);
      this.#room?.();
    });
  }

  /** The chunk is complete when this resolves. */
  async finish(): Promise<void> {
    this.ff.socket.end();
    if (await this.ff.ended !== 0) throw this.#failure();
  }

  async cancel(): Promise<void> {
    this.ff.child.kill('SIGKILL');
    this.ff.socket.destroy();
    await this.ff.ended;
    await rm(this.job.out, { force: true });
  }

  #failure(): Error {
    const code = this.#code ?? null, text = `The encoder ended early (exit code ${code}): ${this.ff.log()}`;
    return code === null ? new Error(text) : failure(this.job, text);
  }
}
