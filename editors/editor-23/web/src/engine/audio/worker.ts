// The mixing worker: holds the project, fetches sound and analyses, and renders chunks of
// the finished mix (time-stretched when the playback speed is not 1).
import { analysisIds, createMixer } from '../../../../shared/audio/mixer.ts';
import { Stretcher, HOP } from '../../../../shared/audio/stretch.ts';
import type { Mixer, SourceRange } from '../../../../shared/audio/types.ts';
import type { AudioAnalysis, ProjectData } from '../../../../shared/types.ts';
import { SAMPLE_RATE } from '../../../../shared/types.ts';
import { PcmStore } from './pcm-store.ts';
import type { FromWorker, SoundMedia, ToWorker } from './protocol.ts';

type Render = Extract<ToWorker, { type: 'render' }>;

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
const report = (e: unknown) => post({ type: 'error', message: e instanceof Error ? (e.stack ?? e.message) : String(e) });

const store = new PcmStore(self.location.origin);
let project: ProjectData | null = null;
let media: Record<string, SoundMedia> = {};
let mixer: Mixer | null = null;

// ---------------------------------------------------------------- analyses

const analyses = new Map<string, AudioAnalysis>();
const analysisJobs = new Map<string, Promise<void>>();
const analysisRetry = new Map<string, number>();

/**
 * Sound and analysis are only asked for once the file has been processed. A file the library
 * does not know (yet) is not asked for either.
 */
const ready = (id: string) => !!media[id] && media[id].status !== 'processing';

function loadAnalysis(id: string): Promise<void> {
  if (analyses.has(id) || !ready(id)) return Promise.resolve();
  let job = analysisJobs.get(id);
  if (job) return job;
  if (performance.now() < (analysisRetry.get(id) ?? 0)) return Promise.resolve();
  const url = new URL(`/api/media/${encodeURIComponent(id)}/analysis`, self.location.origin);
  job = fetch(url, { signal: AbortSignal.timeout(8000) })
    .then(async (res) => {
      if (!res.ok) throw new Error(`analysis ${res.status}`);
      analyses.set(id, (await res.json()) as AudioAnalysis);
      // a mixer made without it is out of date
      mixer = null;
      rated = null;
      if (analysisRetry.delete(id)) post({ type: 'changed' });
    })
    .catch(() => {
      analysisRetry.set(id, performance.now() + 1000);
    })
    .finally(() => analysisJobs.delete(id));
  analysisJobs.set(id, job);
  return job;
}

// ---------------------------------------------------------------- the mixer

const provider = {
  pcm: (id: string) => (ready(id) ? store.source(id, media[id].duration) : null),
  analysis: (id: string) => analyses.get(id) ?? null,
};

async function currentMixer(): Promise<Mixer | null> {
  for (;;) {
    const p = project;
    if (!p) return null;
    await Promise.all(analysisIds(p, media).map(loadAnalysis));
    if (p !== project) continue;
    mixer ??= createMixer(p, media, provider);
    return mixer;
  }
}

// ---------------------------------------------------------------- playback speed

const MIX_BLOCK = 1 << 14;
const MIX_KEEP = 64;

/** the mix at another speed: a time stretcher reading from the mixer */
interface Rated {
  key: string;
  mixer: Mixer;
  stretcher: Stretcher;
  blocks: Map<number, { l: Float32Array; r: Float32Array }>;
}
let rated: Rated | null = null;

function mixBlock(r: Rated, b: number): { l: Float32Array; r: Float32Array } {
  let block = r.blocks.get(b);
  if (!block) {
    block = { l: new Float32Array(MIX_BLOCK), r: new Float32Array(MIX_BLOCK) };
    r.mixer.render(b * MIX_BLOCK, MIX_BLOCK, block.l, block.r);
    r.blocks.set(b, block);
    if (r.blocks.size > MIX_KEEP) r.blocks.delete(r.blocks.keys().next().value!);
  }
  return block;
}

function ratedStream(m: Mixer, origin: number, rate: number): Rated {
  const key = `${origin}:${rate}`;
  if (rated && rated.key === key && rated.mixer === m) return rated;
  const stream: Rated = {
    key,
    mixer: m,
    blocks: new Map(),
    stretcher: new Stretcher(
      (from, count, l, r) => {
        for (let done = 0; done < count;) {
          const at = from + done;
          const b = Math.floor(at / MIX_BLOCK);
          const skip = at - b * MIX_BLOCK;
          const n = Math.min(count - done, MIX_BLOCK - skip);
          if (b < 0) {
            l.fill(0, done, done + n);
            r.fill(0, done, done + n);
          } else {
            const block = mixBlock(stream, b);
            l.set(block.l.subarray(skip, skip + n), done);
            r.set(block.r.subarray(skip, skip + n), done);
          }
          done += n;
        }
      },
      Math.round(origin * SAMPLE_RATE), rate, 0, 20,
    ),
  };
  rated = stream;
  return stream;
}

// ---------------------------------------------------------------- requests

/** ranges read by rendering [from, from + count) of the timeline, block-aligned when stretched */
function needsFor(m: Mixer, from: number, count: number): SourceRange[] {
  return count > 0 ? m.needs(from, count).filter((r) => ready(r.mediaId)) : [];
}

let newestPlay = 0;
let newestScrub = 0;

async function render(q: Render): Promise<void> {
  const stale = () => (q.purpose === 'play' ? q.stream < newestPlay : q.stream < newestScrub);
  if (stale()) return;
  const l = new Float32Array(q.count);
  const r = new Float32Array(q.count);
  try {
    await mixInto(q, l, r, stale);
  } catch (e) {
    // silence rather than a stream that waits for a chunk that never comes
    l.fill(0);
    r.fill(0);
    report(e);
  }
  if (stale()) return;
  post({ type: 'chunk', purpose: q.purpose, stream: q.stream, offset: q.offset, l, r }, [l.buffer, r.buffer]);
}

async function mixInto(q: Render, l: Float32Array, r: Float32Array, stale: () => boolean): Promise<void> {
  const m = await currentMixer();
  if (m && !stale()) {
    if (q.rate === 1) {
      const from = Math.round(q.origin * SAMPLE_RATE) + q.offset;
      await store.ensure(needsFor(m, from, q.count));
      m.render(from, q.count, l, r);
    } else {
      const s = ratedStream(m, q.origin, q.rate);
      const span = s.stretcher.span(q.offset, q.offset + q.count);
      const from = Math.max(0, Math.floor((span.from - HOP) / MIX_BLOCK) * MIX_BLOCK);
      const to = Math.ceil((span.to + HOP) / MIX_BLOCK) * MIX_BLOCK;
      await store.ensure(needsFor(m, from, to - from));
      s.stretcher.render(q.offset, q.count, l, r);
    }
  }
}

// one queue per purpose, so that a slow playback request never holds up scrubbing
const queues: Record<Render['purpose'], Promise<void>> = { play: Promise.resolve(), scrub: Promise.resolve() };

async function prefetch(from: number, seconds: number): Promise<void> {
  const m = await currentMixer();
  if (m) await store.ensure(needsFor(m, Math.max(0, Math.round(from * SAMPLE_RATE)), Math.round(seconds * SAMPLE_RATE)));
}

// files that were not there yet are asked for again every second
store.onRecovered = () => {
  rated = null; // it may hold pieces of the mix made without the file
  post({ type: 'changed' });
};
setInterval(() => {
  for (const id of store.waiting()) {
    if (ready(id)) void store.probe(id);
  }
  if (project) {
    for (const id of analysisIds(project, media)) if (analysisRetry.has(id)) void loadAnalysis(id);
  }
}, 1000);

let clock: ReturnType<typeof setInterval> | undefined;

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  switch (message.type) {
    case 'project': {
      for (const [id, item] of Object.entries(message.media)) {
        if (media[id]?.status === 'processing' && item.status !== 'processing') store.forget(id);
      }
      project = message.project;
      media = message.media;
      mixer = null;
      rated = null;
      break;
    }
    case 'render': {
      if (message.purpose === 'play') newestPlay = Math.max(newestPlay, message.stream);
      else newestScrub = Math.max(newestScrub, message.stream);
      queues[message.purpose] = queues[message.purpose].then(() => render(message)).catch(report);
      break;
    }
    case 'prefetch':
      void prefetch(message.from, message.seconds).catch(report);
      break;
    case 'clock':
      // timers in a worker keep their pace when the page is in the background
      clearInterval(clock);
      clock = message.running ? setInterval(() => post({ type: 'tick' }), 40) : undefined;
      break;
  }
};
