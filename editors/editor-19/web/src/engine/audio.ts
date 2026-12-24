// Feeds the shared mixer's output to Web Audio a little ahead of time.
import { audioSegments, duckEnvelope, mix, RATE, type Segment } from '../../../shared/audio.ts';
import type { ProjectData } from '../../../shared/types.ts';
import { mediaById } from '../store.ts';
import { knowLength, needPcm, peaks, readPcm } from './assets.ts';

const BLOCK = 2400; // 50 ms

let ctx: AudioContext | null = null;
export function context(): AudioContext {
  return (ctx ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }));
}

export const meter = { left: 0, right: 0 };

interface Plan {
  segments: Segment[];
  duck: Float32Array | null;
  master: number;
  duckReady: boolean;
}

let planFor: ProjectData | null = null;
let plan: Plan;
function planOf(p: ProjectData): Plan {
  if (p === planFor && plan.duckReady) return plan;
  const segments = audioSegments(p, mediaById);
  for (const s of segments) knowLength(s.mediaId, mediaById(s.mediaId)!.duration!);
  let duck: Float32Array | null = null;
  let duckReady = true;
  if (segments.some((s) => s.duck > 0)) {
    duck = duckEnvelope(p, segments, (id) => {
      const pk = peaks(id);
      if (!pk) duckReady = false;
      return pk;
    });
  }
  planFor = p;
  return (plan = { segments, duck, duckReady, master: p.masterVolume ?? 1 });
}

/** Fetches what the mix needs for `seconds` from time t. */
export function prefetch(p: ProjectData, t: number, seconds: number): Promise<unknown> {
  const jobs: Promise<void>[] = [];
  for (const s of planOf(p).segments) {
    const a = Math.max(t, s.from);
    const b = Math.min(t + seconds, s.to);
    if (b <= a) continue;
    const src = Math.round((s.offset + (a - s.start)) * RATE);
    jobs.push(needPcm(s.mediaId, s.speed, src, Math.ceil((b - a) * RATE)));
  }
  return Promise.all(jobs);
}

let nodes: AudioBufferSourceNode[] = [];
let nextFrame = 0;
let originFrame = 0;
let originTime = 0;

export function start(p: ProjectData, t: number) {
  const c = context();
  stop();
  originFrame = nextFrame = Math.round(t * RATE);
  originTime = c.currentTime + 0.06;
  pump(p);
}

/** Current timeline position according to the sound card. */
export function position(): number {
  const c = context();
  const latency = (c as any).outputLatency || c.baseLatency || 0;
  return originFrame / RATE + Math.max(0, c.currentTime - latency - originTime);
}

function play(data: Float32Array, when: number) {
  const c = context();
  const frames = data.length / 2;
  const buf = c.createBuffer(2, frames, RATE);
  const l = buf.getChannelData(0), r = buf.getChannelData(1);
  for (let i = 0; i < frames; i++) {
    l[i] = data[i * 2];
    r[i] = data[i * 2 + 1];
  }
  const node = c.createBufferSource();
  node.buffer = buf;
  node.connect(c.destination);
  node.start(when);
  nodes.push(node);
  node.onended = () => (nodes = nodes.filter((n) => n !== node));
}

export function pump(p: ProjectData) {
  const c = context();
  const { segments, duck, master } = planOf(p);
  void prefetch(p, nextFrame / RATE, 4);
  // If the tab was busy, skip ahead instead of playing a late burst.
  const late = c.currentTime + 0.01 - (originTime + (nextFrame - originFrame) / RATE);
  if (late > 0) nextFrame += Math.ceil((late * RATE) / BLOCK) * BLOCK;
  while (originTime + (nextFrame - originFrame) / RATE < c.currentTime + 0.25) {
    const data = mix(new Float32Array(BLOCK * 2), nextFrame, segments, readPcm, duck, master);
    let l = 0, r = 0;
    for (let i = 0; i < data.length; i += 2) {
      l = Math.max(l, Math.abs(data[i]));
      r = Math.max(r, Math.abs(data[i + 1]));
    }
    meter.left = Math.max(l, meter.left * 0.85);
    meter.right = Math.max(r, meter.right * 0.85);
    play(data, originTime + (nextFrame - originFrame) / RATE);
    nextFrame += BLOCK;
  }
}

export function stop() {
  for (const n of nodes) {
    n.onended = null;
    try {
      n.stop();
    } catch { /* already stopped */ }
  }
  nodes = [];
  meter.left = meter.right = 0;
}

/** A short burst of sound at t, for stepping frame by frame. */
export async function blip(p: ProjectData, t: number) {
  await prefetch(p, t, 0.1);
  const c = context();
  if (c.state !== 'running') await c.resume();
  const { segments, duck, master } = planOf(p);
  const data = mix(new Float32Array(BLOCK * 2), Math.round(t * RATE), segments, readPcm, duck, master);
  const n = data.length / 2;
  for (let i = 0; i < n; i++) {
    const g = Math.min(1, i / 200, (n - i) / 200);
    data[i * 2] *= g;
    data[i * 2 + 1] *= g;
  }
  stop();
  play(data, c.currentTime + 0.01);
}
