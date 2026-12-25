// Loudness of the whole mix, and the gain that matches it to a target.
import { gainCeiling, limitedLoudness, MAX_GAIN } from '../../../../shared/audio/loudness.ts';
import type { MixSummary } from '../../../../shared/audio/loudness.ts';
import { soundIds } from '../../../../shared/audio/mixer.ts';
import type { MediaItem, ProjectData } from '../../../../shared/types.ts';
import type { MeasureReply, MeasureRequest } from './measure-worker.ts';
import { soundMedia } from './protocol.ts';

export interface Measurement {
  /** integrated loudness, LUFS */
  lufs: number;
  /** highest sample, 1 = full scale */
  peak: number;
  /** what loudnessGain needs to foresee the limiter; pass the measurement on as it is */
  detail?: MixSummary;
}

/**
 * measures the mix as it would be exported with project.loudness = null. Rejects with a
 * message for people when there is nothing to measure or a file is not ready, and with an
 * AbortError when `signal` is aborted.
 */
export function measureLoudness(
  project: ProjectData,
  media: Record<string, MediaItem>,
  opts: { onProgress?(fraction: number): void; signal?: AbortSignal } = {},
): Promise<Measurement> {
  const aborted = () => new DOMException('Measuring was cancelled.', 'AbortError');
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(aborted());
      return;
    }
    const plain = { ...project, loudness: null };
    const known = soundMedia(plain, media);
    const heard = soundIds(plain, known);
    if (!heard.length) {
      reject(new Error('There is no sound in this video to measure.'));
      return;
    }
    const busy = heard.find((id) => known[id].status === 'processing');
    if (busy) {
      reject(new Error(`"${media[busy].name}" is still being processed. Measure again when it is ready.`));
      return;
    }
    const worker = new Worker(new URL('./measure-worker.ts', import.meta.url), { type: 'module' });
    const cancel = () => {
      worker.terminate();
      reject(aborted());
    };
    opts.signal?.addEventListener('abort', cancel, { once: true });
    const finish = () => {
      opts.signal?.removeEventListener('abort', cancel);
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<MeasureReply>) => {
      const reply = event.data;
      if (reply.type === 'progress') opts.onProgress?.(reply.fraction);
      else if (reply.type === 'done') {
        finish();
        resolve(reply.result);
      } else {
        finish();
        reject(new Error(reply.message));
      }
    };
    worker.onerror = (e) => {
      finish();
      reject(new Error(`The loudness could not be measured. ${e.message ?? ''}`.trim()));
    };
    const names = Object.fromEntries(heard.map((id) => [id, media[id].name]));
    worker.postMessage({ project: plain, media: known, names } satisfies MeasureRequest);
  });
}

/** without the details of the mix: how far above full scale the highest peak may be pushed */
const BLIND_HEADROOM = 10 ** (10 / 20);

/**
 * the gain for project.loudness that gets closest to `target`, and the loudness it reaches.
 * A mix that would have to be squashed hard stops short of the target.
 */
export function loudnessGain(measured: { lufs: number; peak: number }, target: number): { gain: number; reaches: number } {
  const { lufs, peak } = measured;
  if (!Number.isFinite(lufs) || !Number.isFinite(target)) return { gain: 1, reaches: lufs };
  const detail = (measured as Measurement).detail;
  if (!detail) {
    const top = Math.min(MAX_GAIN, peak > 0 ? BLIND_HEADROOM / peak : MAX_GAIN);
    const gain = Math.min(top, 10 ** ((target - lufs) / 20));
    return { gain, reaches: lufs + 20 * Math.log10(gain) };
  }
  // the limiter takes a little back, so search for the gain (in dB) that lands on the target
  const most = 20 * Math.log10(gainCeiling(detail));
  const reach = (db: number) => limitedLoudness(detail, 10 ** (db / 20));
  let db = Math.min(most, target - lufs);
  let reaches = reach(db);
  let slope = 1;
  for (let i = 0; i < 6 && Math.abs(reaches - target) > 0.05; i++) {
    const next = Math.min(most, db + (target - reaches) / slope);
    if (next === db) break;
    const there = reach(next);
    slope = Math.min(1, Math.max(0.3, (there - reaches) / (next - db)));
    db = next;
    reaches = there;
  }
  return { gain: 10 ** (db / 20), reaches };
}
