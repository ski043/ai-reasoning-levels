// Reads the prepared sound of a media file as Whisper wants it: mono at 16 kHz.
import { open, type FileHandle } from 'node:fs/promises';
import { BLOCK } from '@shared/audio/base';
import { Resampler } from '@shared/audio/resample';
import { RATE } from './mel';

const SOURCE_RATE = 48_000, RATIO = SOURCE_RATE / RATE;
/** Bytes of one sample, left and right. */
const FRAME = 4;

export class Sound {
  private constructor(private readonly file: FileHandle, /** In samples at 16 kHz. */ readonly length: number) {}

  static async open(path: string): Promise<Sound> {
    const file = await open(path, 'r');
    return new Sound(file, Math.floor((await file.stat()).size / FRAME / RATIO));
  }

  /** `count` samples from `from`, both at 16 kHz. Outside the file there is silence. */
  async read(from: number, count: number): Promise<Float32Array> {
    const resampler = new Resampler(RATIO);
    const blocks = Math.ceil(count / BLOCK), first = from * RATIO - resampler.reach;
    const source = await this.samples(first, blocks * BLOCK * RATIO + 2 * resampler.reach + 1);
    const out = new Float32Array(blocks * BLOCK), left = new Float32Array(BLOCK), right = new Float32Array(BLOCK);
    for (let b = 0; b < blocks; b++) {
      resampler.render((from + b * BLOCK) * RATIO, left, right, (at, n, l, r) => {
        for (let i = 0, k = 2 * (at - first); i < n; i++, k += 2) { l[i] = source[k] / 32768; r[i] = source[k + 1] / 32768; }
      });
      for (let i = 0; i < BLOCK; i++) out[b * BLOCK + i] = (left[i] + right[i]) / 2;
    }
    return out.subarray(0, count);
  }

  /** Interleaved samples of the file at its own rate. */
  private async samples(from: number, count: number): Promise<Int16Array> {
    const bytes = Buffer.alloc(count * FRAME), skip = Math.max(0, -from) * FRAME;
    for (let at = skip; at < bytes.length;) {
      const { bytesRead } = await this.file.read(bytes, at, bytes.length - at, Math.max(0, from) * FRAME + at - skip);
      if (!bytesRead) break;
      at += bytesRead;
    }
    return new Int16Array(bytes.buffer, bytes.byteOffset, count * 2);
  }

  close(): Promise<void> { return this.file.close(); }
}
