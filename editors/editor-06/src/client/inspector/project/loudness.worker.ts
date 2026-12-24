// Listens to the whole video once, with the mixer that the preview and the export use.
import { LoudnessMeter, Mixer, SAMPLE_RATE, type Loudness } from '@shared/audio';
import { compileProject } from '@shared/timing';
import { PcmStore } from '../../engine/pcm-store';
import type { SoundProject } from '../../engine/sound-project';

export type LoudnessNews = { progress: number } | { result: Loudness & { truePeak: number } } | { error: string };
const tell = (news: LoudnessNews) => self.postMessage(news);

/** The highest point between the samples too, where it could be above them: four times as many points on a smooth curve. */
class TruePeak {
  peak = 0;
  #tail = new Float32Array(3);
  push(x: Float32Array): void {
    let [a, b, c] = this.#tail;
    for (let i = 0; i < x.length; i++) {
      const d = x[i];
      if (Math.max(Math.abs(b), Math.abs(c)) > this.peak * 0.8) {
        for (let k = 0; k < 4; k++) {
          const t = k / 4, v = Math.abs(b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))));
          if (v > this.peak) this.peak = v;
        }
      }
      a = b; b = c; c = d;
    }
    this.#tail.set([a, b, c]);
  }
}

async function listen({ project, media }: SoundProject): Promise<void> {
  const table = new Map(media.map((m) => [m.id, m])), store = new PcmStore(), cp = compileProject(project);
  store.setSilent(media.filter((m) => !m.ready).map((m) => m.id));
  const mixer = new Mixer(cp, (id) => table.get(id)), meter = new LoudnessMeter(), peaks = [new TruePeak(), new TruePeak()];
  const total = Math.ceil(cp.duration * SAMPLE_RATE), left = new Float32Array(SAMPLE_RATE), right = new Float32Array(SAMPLE_RATE);
  let told = 0;
  for (let at = 0; at < total; at += SAMPLE_RATE) {
    const count = Math.min(SAMPLE_RATE, total - at), l = left.subarray(0, count), r = right.subarray(0, count);
    // The second after this one is asked for early, so waiting overlaps with mixing.
    const wait = store.prepare(mixer.needs(at, count));
    if (wait) await wait;
    mixer.render(at, count, store, l, r);
    store.prefetch(mixer.needs(at + count, 2 * SAMPLE_RATE));
    meter.pushFloat(l, r);
    peaks[0].push(l); peaks[1].push(r);
    if (performance.now() - told > 100) { told = performance.now(); tell({ progress: at / total }); }
  }
  const result = meter.result();
  tell({ result: { ...result, truePeak: Math.max(result.peak, peaks[0].peak, peaks[1].peak) } });
}

self.onmessage = ({ data }: MessageEvent<SoundProject>) => { listen(data).catch((e: unknown) => tell({ error: String(e) })); };
