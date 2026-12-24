import type { MediaItem, Project } from '../../../shared/model/types.ts';
import { RATE, stereo, type Stereo } from '../../../shared/audio/dsp.ts';
import { Mixer, type PcmNeed, type PcmProvider, type PcmVariant } from '../../../shared/audio/mixer.ts';
import { Player as Stretcher, type SampleSource } from '../../../shared/audio/stretch.ts';
import { compileProject, type CompiledProject } from '../../../shared/timeline/compile.ts';
import type { FromSound, ToSound } from './protocol.ts';

/** Mixes the sound of the preview with the same code the export uses. */

const post = (message: FromSound, transfer: Transferable[] = []): void => (self as unknown as Worker).postMessage(message, transfer);

const CHUNK = 1 << 17;
const MOST_CHUNKS = 420;
/** Samples that are sent at once. */
const BLOCK = 4800;
/** How long playing waits for samples before it goes on without them. */
const PATIENCE = 1500;

class Samples implements PcmProvider {
  private chunks = new Map<string, Int16Array | null>();
  private loading = new Map<string, Promise<void>>();

  read(mediaId: string, variant: PcmVariant, from: number, count: number, out: Stereo): boolean {
    let complete = true;
    out.l.fill(0, 0, count);
    out.r.fill(0, 0, count);
    let at = Math.max(0, from);
    const end = from + count;
    while (at < end) {
      const n = Math.floor(at / CHUNK);
      const stop = Math.min(end, (n + 1) * CHUNK);
      const key = `${mediaId}/${variant}/${n}`;
      const chunk = this.chunks.get(key);
      if (chunk) {
        // Used last, so it is dropped last.
        this.chunks.delete(key);
        this.chunks.set(key, chunk);
        let s = (at - n * CHUNK) * 2;
        for (let i = at - from; i < stop - from; i++) {
          out.l[i] = chunk[s++] / 32768;
          out.r[i] = chunk[s++] / 32768;
        }
      } else if (chunk === undefined) complete = false;
      at = stop;
    }
    return complete;
  }

  private keys(need: PcmNeed): string[] {
    const list: string[] = [];
    for (let n = Math.floor(need.from / CHUNK); n * CHUNK < need.to; n++) list.push(`${need.mediaId}/${need.variant}/${n}`);
    return list;
  }

  has(needs: readonly PcmNeed[]): boolean {
    return needs.every((need) => this.keys(need).every((key) => this.chunks.has(key)));
  }

  async load(needs: readonly PcmNeed[]): Promise<void> {
    await Promise.all(needs.flatMap((need) => this.keys(need)).filter((key) => !this.chunks.has(key)).map((key) => {
      let job = this.loading.get(key);
      if (!job) {
        job = this.fetch(key).finally(() => this.loading.delete(key));
        this.loading.set(key, job);
      }
      return job;
    }));
  }

  private async fetch(key: string): Promise<void> {
    const [media, variant, n] = key.split('/');
    try {
      const res = await fetch(`/api/media/${media}/pcm?from=${Number(n) * CHUNK}&count=${CHUNK}${variant === 'clean' ? '&v=clean' : ''}`, { priority: 'high' } as RequestInit);
      if (res.status === 422 || res.status === 404) { this.chunks.set(key, null); return; }
      if (!res.ok) throw new Error(String(res.status));
      this.chunks.set(key, new Int16Array(await res.arrayBuffer()));
      for (const old of this.chunks.keys()) {
        if (this.chunks.size <= MOST_CHUNKS) break;
        this.chunks.delete(old);
      }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

/** Lets the mix be read from any place, as long as it mostly moves forward. */
class Tape implements SampleSource {
  private mixer: Mixer;
  private size = 1 << 17;
  private l = new Float32Array(this.size);
  private r = new Float32Array(this.size);
  private start = 0;
  private end = 0;
  constructor(mixer: Mixer, from: number) {
    this.mixer = mixer;
    this.start = this.end = Math.max(0, from);
    mixer.seek(this.end);
  }
  read(from: number, count: number, out: Stereo): void {
    out.l.fill(0, 0, count);
    out.r.fill(0, 0, count);
    if (from + count > this.end) {
      const n = Math.max(1024, from + count - this.end);
      if (this.end + n - this.start > this.size) {
        const keep = Math.min(this.end - this.start, this.size >> 1);
        this.l.copyWithin(0, this.end - keep - this.start, this.end - this.start);
        this.r.copyWithin(0, this.end - keep - this.start, this.end - this.start);
        this.start = this.end - keep;
      }
      const m = Math.min(n, this.size - (this.end - this.start));
      const part = this.mixer.render(m);
      this.l.set(part.l, this.end - this.start);
      this.r.set(part.r, this.end - this.start);
      this.end += m;
    }
    const a = Math.max(from, this.start);
    const b = Math.min(from + count, this.end);
    if (b > a) {
      out.l.set(this.l.subarray(a - this.start, b - this.start), a - from);
      out.r.set(this.r.subarray(a - this.start, b - this.start), a - from);
    }
  }
}

const samples = new Samples();
let media = new Map<string, MediaItem>();
let project: Project | null = null;
let compiled: CompiledProject | null = null;
let current = 0;
let until = 0;
let wake: (() => void) | null = null;

function recompile(): void {
  compiled = project ? compileProject(project, (id) => media.get(id)) : null;
}

const sleepOr = (ms: number, work: Promise<unknown>): Promise<unknown> => Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms))]);

async function play(run: number, from: number, rate: number): Promise<void> {
  if (!compiled) return;
  const mixer = new Mixer(compiled, samples);
  let offset = 0;
  let started = false;
  let stretcher: Stretcher | null = null;
  const total = Math.ceil((mixer.length - from) / rate);
  const place = (o: number) => from + Math.floor(o * rate);
  while (current === run) {
    if (offset >= until) {
      await new Promise<void>((resolve) => { wake = resolve; });
      continue;
    }
    const needs = mixer.needs(place(offset), place(offset + BLOCK) + (rate === 1 ? 0 : 24000));
    if (!samples.has(needs)) await sleepOr(PATIENCE, samples.load(needs));
    if (current !== run) return;
    // What comes after it is loaded while this part is played.
    void samples.load(mixer.needs(place(offset), place(offset) + Math.round(RATE * 6 * rate)));
    if (!started) {
      started = true;
      if (rate === 1) mixer.seek(from);
      else stretcher = new Stretcher(new Tape(mixer, from), { at: (local) => from + local * rate, direction: 1, plain: false, keepPitch: true, pitch: 1 });
    }
    const out = stereo(BLOCK);
    if (stretcher) stretcher.render(offset, BLOCK, out, 0);
    else mixer.render(BLOCK, out);
    const last = offset + BLOCK >= total;
    post({ type: 'block', run, offset, l: out.l as Float32Array<ArrayBuffer>, r: out.r as Float32Array<ArrayBuffer>, last }, [out.l.buffer, out.r.buffer]);
    offset += BLOCK;
    if (last) return;
    // Other messages get their turn.
    if (offset % (BLOCK * 8) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

let peekMixer: { compiled: CompiledProject; mixer: Mixer } | null = null;
async function peek(id: number, from: number, count: number): Promise<void> {
  if (!compiled) return;
  if (peekMixer?.compiled !== compiled) peekMixer = { compiled, mixer: new Mixer(compiled, samples) };
  const { mixer } = peekMixer;
  const needs = mixer.needs(from, from + count);
  if (!samples.has(needs)) await sleepOr(250, samples.load(needs));
  mixer.seek(from);
  const out = mixer.render(count);
  post({ type: 'peek', id, l: out.l as Float32Array<ArrayBuffer>, r: out.r as Float32Array<ArrayBuffer> }, [out.l.buffer, out.r.buffer]);
}

self.onmessage = (event: MessageEvent<ToSound>) => {
  const m = event.data;
  switch (m.type) {
    case 'media': media = new Map(m.media.map((x) => [x.id, x])); recompile(); break;
    case 'project': project = m.project; recompile(); break;
    case 'play':
      current = m.run;
      until = m.until;
      wake?.();
      void play(m.run, m.from, m.rate);
      break;
    case 'more':
      if (m.run !== current) break;
      until = m.until;
      wake?.();
      break;
    case 'stop': current = 0; wake?.(); break;
    case 'near': if (compiled) void samples.load(new Mixer(compiled, samples).needs(m.from, m.from + RATE * 3)); break;
    case 'peek': void peek(m.id, m.from, m.count); break;
  }
};
