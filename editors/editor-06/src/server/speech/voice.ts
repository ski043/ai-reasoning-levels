// Finds out where somebody speaks, with a very small model (Silero VAD). Whisper invents text for silence and music, so
// it only gets to hear what this one takes for a voice.
import { join } from 'node:path';
import ort from 'onnxruntime-node';
import type { InferenceSession, Tensor } from 'onnxruntime-node';

/** The model says for every 32 ms how likely it is that somebody speaks. */
export const STEP = 512;
/** It also wants to see the end of the step before. */
const BEFORE = 64;

export class VoiceFinder {
  private constructor(private readonly model: InferenceSession) {}

  static async load(folder: string): Promise<VoiceFinder> {
    return new VoiceFinder(await ort.InferenceSession.create(join(folder, 'onnx/model.onnx'), { intraOpNumThreads: 1, interOpNumThreads: 1 }));
  }

  /** A listener that is given one sound piece by piece. It remembers what it has heard before. */
  listen(): (sound: Float32Array) => Promise<Float32Array> {
    const rate = new ort.Tensor('int64', BigInt64Array.of(16_000n), []);
    let state: Tensor = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
    let before = new Float32Array(BEFORE);
    /** `sound` is a whole number of steps long, except at the very end. */
    return async (sound) => {
      const out = new Float32Array(Math.ceil(sound.length / STEP));
      for (let i = 0; i < out.length; i++) {
        const input = new Float32Array(BEFORE + STEP);
        input.set(before);
        input.set(sound.subarray(i * STEP, (i + 1) * STEP), BEFORE);
        before = input.slice(STEP);
        const result = await this.model.run({ input: new ort.Tensor('float32', input, [1, input.length]), state, sr: rate });
        state = result.stateN as Tensor;
        out[i] = (result.output.data as Float32Array)[0];
      }
      return out;
    };
  }
}
