// Runs the mixer over the whole timeline and measures it. One request per worker; the
// caller ends the worker when it has the answer (or does not want it any more).
import { createSummary, createLoudnessMeter } from '../../../../shared/audio/loudness.ts';
import { analysisIds, createMixer, softLimit } from '../../../../shared/audio/mixer.ts';
import type { AudioAnalysis, ProjectData } from '../../../../shared/types.ts';
import { SAMPLE_RATE } from '../../../../shared/types.ts';
import { PcmStore } from './pcm-store.ts';
import type { Measurement } from './measure.ts';
import type { SoundMedia } from './protocol.ts';

export interface MeasureRequest {
  project: ProjectData;
  media: Record<string, SoundMedia>;
  /** file names, for messages people can understand */
  names: Record<string, string>;
}

export type MeasureReply =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; result: Measurement }
  | { type: 'error'; message: string };

const post = (reply: MeasureReply, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function analysisOf(id: string): Promise<AudioAnalysis | null> {
  try {
    const res = await fetch(new URL(`/api/media/${encodeURIComponent(id)}/analysis`, self.location.origin));
    return res.ok ? ((await res.json()) as AudioAnalysis) : null;
  } catch {
    return null;
  }
}

async function measure({ project, media, names }: MeasureRequest): Promise<Measurement> {
  const unreadable = (id: string) => new Error(`The sound of "${names[id] ?? 'a file'}" could not be read. Try again in a moment.`);
  const analyses = new Map<string, AudioAnalysis>();
  await Promise.all(analysisIds(project, media).map(async (id) => {
    const a = await analysisOf(id);
    if (!a) throw unreadable(id);
    analyses.set(id, a);
  }));
  const store = new PcmStore(self.location.origin, 128 * 1024 * 1024);
  const mixer = createMixer(project, media, {
    pcm: (id) => store.source(id, media[id]?.duration ?? null),
    analysis: (id) => analyses.get(id) ?? null,
  }, { unlimited: true });

  const meter = createLoudnessMeter();
  const summary = createSummary(mixer.length);
  const block = SAMPLE_RATE;
  const l = new Float32Array(block);
  const r = new Float32Array(block);
  for (let at = 0; at < mixer.length; at += block) {
    const n = Math.min(block, mixer.length - at);
    const needs = mixer.needs(at, n);
    for (let attempt = 1; !(await store.ensure(needs)); attempt++) {
      if (attempt === 4) throw unreadable(store.waiting()[0] ?? needs[0]?.mediaId);
      await pause(1100);
    }
    mixer.render(at, n, l, r);
    summary.push(l, r, n);
    // what an export without a loudness match plays
    for (let i = 0; i < n; i++) {
      l[i] = softLimit(l[i]);
      r[i] = softLimit(r[i]);
    }
    meter.push(l, r, n);
    post({ type: 'progress', fraction: (at + n) / mixer.length });
  }
  const lufs = meter.integrated();
  if (!Number.isFinite(lufs)) throw new Error('There is nothing loud enough to measure: the video is silent.');
  return { lufs, peak: meter.peak(), detail: summary.finish() };
}

self.onmessage = (event: MessageEvent<MeasureRequest>) => {
  measure(event.data).then(
    (result) => post({ type: 'done', result }, [result.detail!.peaks.buffer, result.detail!.energy.buffer] as ArrayBuffer[]),
    (e) => post({ type: 'error', message: e instanceof Error ? e.message : String(e) }),
  );
};
