import type { MediaLookup, Voice } from '../timing';
import { fadeAt, hasCurve, propAt, speedOf } from '../timing';
import { BLOCK, SAMPLE_RATE, clamp, type PcmReader } from './base';
import { Tails, planFx, semitonesOf, structureOf, tailBlocks, type FxPlan } from './fx/chain';
import { Path } from './path';
import { mapItem, mapPath, sameMapping, sampleAt, whenHeard, type Mapping } from './source';
import { Stream, type AddNeed } from './stream';

/** Live changes glide over this many samples (10.7 ms). */
export const RAMP = 2 * BLOCK;
/** Softens hard cuts in the middle of a sound (2 ms). */
const DECLICK = 96;
/** Automation is worked out this often and glides in between. */
const STEP = 64;
/** Reverb and echo that began longer ago than this are not rebuilt after a jump. */
const TAIL_MEMORY = Math.ceil((2 * SAMPLE_RATE) / BLOCK);

const smoothstep = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x));

/** One voice of the timeline: when it sounds and how loud. */
export class Member {
  /** First sample and the one after the last. */
  readonly from: number;
  to: number;
  /** The piece that ends where this one begins, with the same sound going on across the cut. */
  private before: Member | null = null;
  private declickIn: number | null = null;
  private declickOut: number | null = null;
  /** Cross-fades with a copy of the same sound have to add up to a constant level, not a constant power. */
  private sameSoundIn = false;
  private sameSoundOut = false;
  /** Between these samples only automation can change the level. */
  private flatFrom = 0;
  private flatTo = 0;
  private readonly automated: boolean;
  private readonly fadeIn: number;
  private readonly fadeOut: number;

  private rampFrom = NaN;
  private rampL = 0;
  private rampR = 0;
  private lastL = 0;
  private lastR = 0;
  private lastBlock = NaN;

  constructor(readonly voice: Voice, private readonly map: Mapping) {
    this.from = Math.round(voice.from * SAMPLE_RATE);
    this.to = Math.max(this.from, Math.round(voice.to * SAMPLE_RATE));
    const { keyframes } = voice.item;
    this.automated = !!(keyframes?.volume?.length || keyframes?.pan?.length);
    this.fadeIn = voice.crossIn ? 0 : voice.item.fadeIn || 0;
    this.fadeOut = voice.crossOut ? 0 : voice.item.fadeOut || 0;
    this.finish();
  }

  /** Lets this piece follow `other` without any softening of the cut: it is one continuous sound. */
  follow(other: Member): void {
    other.to = this.from;
    this.before = other;
    this.finish();
    other.declickOut = null;
    other.updateFlat();
  }

  crossWithSameSound(next: Member): void { this.sameSoundOut = true; next.sameSoundIn = true; }

  private finish(): void {
    const { map, voice } = this;
    const sample = (n: number) => sampleAt(map, n);
    const starts = map.first - 0.0005 * SAMPLE_RATE, ends = map.end + 0.0005 * SAMPLE_RATE;
    const margin = 0.001 * SAMPLE_RATE;
    this.declickIn = this.declickOut = null;
    if (voice.crossIn) {
      // The file can begin in the middle of a cross-fade, when the item starts at the very start of the file.
      if (sample(this.from) < starts) this.declickIn = Math.ceil(whenHeard(map, map.first));
    } else if (this.fadeIn <= 0 && !this.before && sample(this.from) > map.first + margin) this.declickIn = this.from;
    if (voice.crossOut) {
      if (sample(this.to) > ends) this.declickOut = Math.floor(whenHeard(map, map.end));
    } else if (this.fadeOut <= 0 && sample(this.to) < map.end - margin) this.declickOut = this.to;
    this.updateFlat();
  }

  private updateFlat(): void {
    const { voice } = this;
    const s = SAMPLE_RATE;
    this.flatFrom = Math.max(this.from, (voice.start + this.fadeIn) * s, voice.crossIn ? voice.crossIn[1] * s : 0, this.declickIn == null ? 0 : this.declickIn + DECLICK, this.before ? this.from + DECLICK : 0);
    this.flatTo = Math.min(this.to, (voice.end - this.fadeOut) * s, voice.crossOut ? voice.crossOut[0] * s : Infinity, this.declickOut == null ? Infinity : this.declickOut - DECLICK);
  }

  /** Forgets live changes: after a jump every value is reached at once. */
  settle(): void { this.rampFrom = this.lastBlock = NaN; }

  /** Volume, pan and track at sample n. */
  private level(n: number): [number, number] {
    const { item, trackGain, start } = this.voice;
    const local = n / SAMPLE_RATE - start;
    const volume = clamp(propAt(item, 'volume', local, 1), 0, 2) * trackGain;
    const pan = clamp(propAt(item, 'pan', local, 0), -1, 1);
    if (pan === 0) return [volume, volume];
    const angle = ((pan + 1) * Math.PI) / 4;
    return [volume * Math.SQRT2 * Math.cos(angle), volume * Math.SQRT2 * Math.sin(angle)];
  }

  /** Fades, cross-fades and softened cuts at sample n. */
  private shape(n: number): number {
    if (n < this.from || n >= this.to) return 0;
    if (n >= this.flatFrom && n < this.flatTo) return 1;
    const { voice } = this;
    const t = n / SAMPLE_RATE;
    let g = this.fadeIn > 0 || this.fadeOut > 0 ? fadeAt(t - voice.start, voice.end - voice.start, this.fadeIn, this.fadeOut) : 1;
    if (voice.crossIn) {
      const s = Math.sin((clamp((t - voice.crossIn[0]) / Math.max(1e-9, voice.crossIn[1] - voice.crossIn[0]), 0, 1) * Math.PI) / 2);
      g *= this.sameSoundIn ? s * s : s;
    }
    if (voice.crossOut) {
      const c = Math.cos((clamp((t - voice.crossOut[0]) / Math.max(1e-9, voice.crossOut[1] - voice.crossOut[0]), 0, 1) * Math.PI) / 2);
      g *= this.sameSoundOut ? c * c : c;
    }
    if (this.declickIn != null) g *= smoothstep((n - this.declickIn + 0.5) / DECLICK);
    if (this.declickOut != null) g *= smoothstep((this.declickOut - n - 0.5) / DECLICK);
    return g;
  }

  /** Gains at sample n as the project says, without any glide from a live change. */
  gainsAt(n: number): [number, number] {
    const [l, r] = this.level(n), s = this.shape(n);
    if (this.before && n >= this.from && n < this.from + DECLICK) {
      const [bl, br] = this.before.gainsAt(this.from - 1), x = smoothstep((n - this.from + 0.5) / DECLICK);
      return [bl + (l * s - bl) * x, br + (r * s - br) * x];
    }
    return [l * s, r * s];
  }

  inBlock(k: number): boolean { return this.from < (k + 1) * BLOCK && this.to > k * BLOCK; }

  /** The gains that were really used on the last sample before block k. */
  private heardBefore(k: number): [number, number] { return this.lastBlock === k - 1 ? [this.lastL, this.lastR] : [0, 0]; }

  /** Takes over from the same voice before a change, so that the level glides from the old to the new value. */
  takeOver(old: Member | null, k: number): void {
    const n = k * BLOCK;
    const gliding = !!old && n < old.rampFrom + RAMP;
    const [wasL, wasR] = old ? old.gainsAt(n) : [0, 0];
    const [l, r] = this.gainsAt(n);
    if (old) { this.lastL = old.lastL; this.lastR = old.lastR; this.lastBlock = old.lastBlock; }
    if (!gliding && Math.abs(l - wasL) < 1e-6 && Math.abs(r - wasR) < 1e-6) return;
    // A voice that begins only now starts by itself.
    if (!old && this.from >= n) return;
    this.rampFrom = n;
    [this.rampL, this.rampR] = old ? old.heardBefore(k) : [0, 0];
  }

  /** Adds block k of `srcL/R` to `outL/R` with this voice's gains. */
  mix(k: number, srcL: Float32Array, srcR: Float32Array, outL: Float32Array, outR: Float32Array): void {
    const n0 = k * BLOCK;
    const ramping = n0 < this.rampFrom + RAMP;
    if (!ramping && !this.automated && n0 >= this.flatFrom && n0 + BLOCK <= this.flatTo) {
      const [l, r] = this.level(n0);
      if (l === 1 && r === 1) for (let i = 0; i < BLOCK; i++) { outL[i] += srcL[i]; outR[i] += srcR[i]; }
      else for (let i = 0; i < BLOCK; i++) { outL[i] += srcL[i] * l; outR[i] += srcR[i] * r; }
      this.lastL = l; this.lastR = r;
    } else {
      const seam = this.before && n0 < this.from + DECLICK ? this.before.gainsAt(this.from - 1) : null;
      let a = this.level(n0), l = 0, r = 0;
      for (let s = 0; s < BLOCK; s += STEP) {
        const b = this.automated ? this.level(n0 + s + STEP) : a;
        for (let i = 0; i < STEP; i++) {
          const n = n0 + s + i, x = i / STEP, shape = this.shape(n);
          l = (a[0] + (b[0] - a[0]) * x) * shape; r = (a[1] + (b[1] - a[1]) * x) * shape;
          if (seam && n >= this.from && n < this.from + DECLICK) {
            const y = smoothstep((n - this.from + 0.5) / DECLICK);
            l = seam[0] + (l - seam[0]) * y; r = seam[1] + (r - seam[1]) * y;
          }
          if (ramping) {
            const y = (n - this.rampFrom + 1) / RAMP;
            l = this.rampL + (l - this.rampL) * y; r = this.rampR + (r - this.rampR) * y;
          }
          outL[s + i] += srcL[s + i] * l; outR[s + i] += srcR[s + i] * r;
        }
        a = b;
      }
      this.lastL = l; this.lastR = r;
    }
    this.lastBlock = k;
  }

  /** What is left of a voice that was just taken away: a quick fade to nothing. Returns null if it was silent. */
  farewell(k: number): Farewell | null {
    const [l, r] = this.heardBefore(k);
    const [nl, nr] = this.gainsAt(k * BLOCK);
    return (l || r) && (nl || nr || k * BLOCK < this.rampFrom + RAMP) ? { from: k, left: l, right: r } : null;
  }
}

interface Farewell { from: number; left: number; right: number }

function mixFarewell(f: Farewell, k: number, srcL: Float32Array, srcR: Float32Array, outL: Float32Array, outR: Float32Array): void {
  for (let i = 0; i < BLOCK; i++) {
    const g = 1 - ((k - f.from) * BLOCK + i + 1) / RAMP;
    outL[i] += srcL[i] * f.left * g; outR[i] += srcR[i] * f.right * g;
  }
}

interface Region { from: number; to: number }

/**
 * All voices that play the same file at the same place with the same effects, for example the pieces of a clip that was
 * split. They share one stream, so a split cannot be heard.
 */
export class Run {
  readonly members: Member[] = [];
  readonly structure: string;
  private stream: Stream;
  private tails: Tails | null = null;
  private readonly tail: number;
  /** Blocks in which the stream runs, warm-up included. */
  private regions: Region[] = [];
  private farewells: Farewell[] = [];
  private next = NaN;
  /** Fades the whole run in or out after a live change. */
  private glide: { from: number; start: number; end: number } | null = null;
  private readonly wetL = new Float32Array(BLOCK);
  private readonly wetR = new Float32Array(BLOCK);

  constructor(readonly map: Mapping, readonly plan: FxPlan, readonly key: string) {
    this.structure = structureOf(plan);
    this.stream = new Stream(map, plan);
    this.tail = tailBlocks(plan);
  }

  /** Call once after all members are in. */
  seal(): void {
    const { members } = this;
    members.sort((a, b) => a.from - b.from);
    for (let i = 1; i < members.length; i++) {
      const a = members[i - 1], b = members[i];
      if (!a.voice.crossOut && !b.voice.crossIn && Math.abs(b.from - a.to) <= 1) b.follow(a);
      if (a.voice.crossOut && b.voice.crossIn && Math.abs(a.voice.crossOut[0] - b.voice.crossIn[0]) < 1e-6) a.crossWithSameSound(b);
    }
    this.regions = [];
    for (const m of members) {
      if (m.to <= m.from) continue;
      const from = Math.floor(m.from / BLOCK) - this.stream.lead, to = Math.floor((m.to - 1) / BLOCK);
      const last = this.regions.at(-1);
      if (last && from <= last.to + 1) last.to = Math.max(last.to, to); else this.regions.push({ from, to });
    }
  }

  /** Goes on with the state of `old`, which played the same place with the same kind of effects. */
  inherit(old: Run, k: number): void {
    this.stream = old.stream;
    this.stream.set(this.plan);
    this.tails = old.tails;
    this.tails?.set(this.plan);
    this.next = old.next;
    this.glide = old.glide;
    this.farewells = old.farewells.filter((f) => k < f.from + RAMP / BLOCK);
    const before = new Map(old.members.map((m) => [m.voice.id, m]));
    for (const m of this.members) {
      const was = before.get(m.voice.id);
      // One that now ends right here has no time left to glide; its old self fades out instead.
      const cutShort = !!was && was.to !== m.to && m.to < k * BLOCK + RAMP;
      m.takeOver(was && !cutShort ? was : null, k);
      if (!cutShort) before.delete(m.voice.id);
    }
    for (const gone of before.values()) {
      const f = gone.farewell(k);
      if (f) this.farewells.push(f);
    }
  }

  /** Fades in when it appears while it should already be sounding. */
  appear(k: number): void { if (this.members.some((m) => m.from < k * BLOCK && m.to > k * BLOCK)) this.glide = { from: k, start: 0, end: 1 }; }
  /** Fades out over the next blocks. False if there is nothing to hear any more. */
  vanish(k: number): boolean {
    if (this.next !== k || !this.sounding(k)) return false;
    this.glide = { from: k, start: this.levelAt(k), end: 0 };
    return true;
  }
  finished(k: number): boolean { return !!this.glide && this.glide.end === 0 && k >= this.glide.from + RAMP / BLOCK; }

  private levelAt(k: number): number {
    const g = this.glide;
    return g ? g.start + (g.end - g.start) * clamp(((k - g.from) * BLOCK) / RAMP, 0, 1) : 1;
  }

  reset(): void {
    this.stream.reset();
    this.next = NaN;
    this.tails = null;
    this.glide = null;
    this.farewells = [];
    for (const m of this.members) m.settle();
  }

  private regionAt(k: number): Region | undefined {
    const { regions } = this;
    let lo = 0, hi = regions.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, r = regions[mid];
      if (k < r.from) hi = mid - 1; else if (k > r.to) lo = mid + 1; else return r;
    }
    // A voice that was just removed still needs a moment.
    return this.farewells.some((f) => k < f.from + RAMP / BLOCK) ? { from: k, to: k } : undefined;
  }

  private ringing(k: number): boolean {
    return this.tail > 0 && this.regions.some((r) => k > r.to && k <= r.to + this.tail);
  }
  private sounding(k: number): boolean { return !!this.regionAt(k) || this.ringing(k); }

  /** First block to work through so that block k sounds as if everything before had been played. */
  private startFor(k: number): number {
    if (!this.tail) return k;
    let first = k;
    for (const r of this.regions) {
      const heard = r.from + this.stream.lead;
      if (heard <= k && r.to >= k - Math.min(TAIL_MEMORY, this.tail)) first = Math.min(first, Math.max(heard, k - Math.min(TAIL_MEMORY, this.tail)));
    }
    return first;
  }

  /** Adds block k to the bus. */
  render(k: number, pcm: PcmReader, busL: Float32Array, busR: Float32Array): void {
    if (!this.sounding(k)) return;
    if (this.tail > 0 && this.next !== k) {
      this.tails = new Tails(this.plan);
      for (let b = this.startFor(k); b < k; b++) this.produce(b, pcm, null, null);
    }
    this.produce(k, pcm, busL, busR);
    this.next = k + 1;
  }

  private produce(k: number, pcm: PcmReader, busL: Float32Array | null, busR: Float32Array | null): void {
    const { stream, wetL, wetR, glide } = this;
    const region = this.regionAt(k);
    if (region) stream.render(k, region.from, pcm);
    // Plain voices go straight to the bus; reverb, echo and glides need the sum of the run first.
    const direct = !this.tails && !glide && busL && busR;
    const outL = direct ? busL : wetL, outR = direct ? busR : wetR;
    if (!direct) { wetL.fill(0); wetR.fill(0); }
    if (region) {
      for (const m of this.members) if (m.inBlock(k)) m.mix(k, stream.left, stream.right, outL, outR);
      for (const f of this.farewells) if (k < f.from + RAMP / BLOCK) mixFarewell(f, k, stream.left, stream.right, outL, outR);
    }
    if (direct) return;
    this.tails?.process(wetL, wetR);
    if (!busL || !busR) return;
    const a = this.levelAt(k), b = this.levelAt(k + 1), step = (b - a) / BLOCK;
    for (let i = 0, g = a + step; i < BLOCK; i++, g += step) { busL[i] += wetL[i] * g; busR[i] += wetR[i] * g; }
    if (glide && glide.end === 1 && b === 1) this.glide = null;
  }

  /** Reports the file samples that render() will read for blocks k0..k1. */
  needs(k0: number, k1: number, jump: boolean, add: AddNeed): void {
    const fresh = jump || this.next !== k0;
    const first = fresh ? this.startFor(k0) : k0;
    for (const r of this.regions) {
      const from = Math.max(first, r.from), to = Math.min(k1, r.to);
      if (from <= to) this.stream.needs(from, to, r.from, fresh || from !== k0, add);
    }
    if (this.farewells.length && !jump) this.stream.needs(k0, Math.min(k1, k0 + RAMP / BLOCK), k0, false, add);
  }
}

/** Everything about the sound of a voice but its time and its loudness. */
const soundOf = ({ item, mediaId }: Voice) => ({ mediaId, reverse: !!item.reverse, keepPitch: item.keepPitch !== false, semitones: semitonesOf(item.audioFx), plan: planFx(item.audioFx) });

/**
 * Voices whose speed changes, each with those that go on where it stops. Pieces of a split clip share one path that
 * way, also the ones in which the speed happens to stay the same.
 */
function chainsOf(voices: Voice[]): Voice[][] {
  if (!voices.some((v) => hasCurve(v.item))) return [];
  const open = new Map<string, Voice[][]>();
  for (const voice of [...voices].sort((a, b) => a.start - b.start)) {
    const key = JSON.stringify(soundOf(voice)), chains = open.get(key) ?? [];
    const before = chains.find((c) => Path.goesOn(c[c.length - 1].item, voice.item));
    if (before) before.push(voice); else chains.push([voice]);
    open.set(key, chains);
  }
  return [...open.values()].flat().filter((c) => c.some((v) => hasCurve(v.item)));
}

/** Groups voices into runs. */
export function buildRuns(voices: Voice[], media: MediaLookup): Run[] {
  const runs: Run[] = [];
  const buckets = new Map<string, Map<number, Run>>();
  const chains = chainsOf(voices), chained = new Set(chains.flat());
  for (const chain of chains) {
    const { plan, ...sound } = soundOf(chain[0]), map = mapPath(chain.map((v) => v.item), { ...sound, duration: media(sound.mediaId)?.duration ?? null });
    const run = new Run(map, plan, `path|${JSON.stringify(sound)}|${JSON.stringify(plan)}`);
    for (const voice of chain) run.members.push(new Member(voice, map));
    runs.push(run);
  }
  for (const voice of [...voices].sort((a, b) => a.from - b.from)) {
    if (chained.has(voice)) continue;
    const { item } = voice;
    const speed = speedOf(item);
    const map = mapItem({
      mediaId: voice.mediaId, start: item.start, in: item.in, out: item.out, speed, reverse: !!item.reverse,
      keepPitch: item.keepPitch !== false, semitones: semitonesOf(item.audioFx), duration: media(voice.mediaId)?.duration ?? null,
    });
    const plan = planFx(item.audioFx);
    const key = `${map.mediaId}|${map.reverse}|${map.speed.toFixed(6)}|${map.pitch.toFixed(6)}|${JSON.stringify(plan)}`;
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, (bucket = new Map()));
    const place = Math.round(map.offset), reach = Math.ceil(1.01 * Math.max(1, speed));
    let run: Run | undefined;
    for (let d = 0; d <= reach && !run; d++) {
      for (const p of [place - d, place + d]) { const r = bucket.get(p); if (r && sameMapping(r.map, map)) run = r; }
    }
    if (!run) { run = new Run(map, plan, key); bucket.set(place, run); runs.push(run); }
    run.members.push(new Member(voice, run.map));
  }
  for (const r of runs) r.seal();
  return runs;
}
