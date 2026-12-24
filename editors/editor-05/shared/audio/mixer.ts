import type { AudioItem, AudioProps, Clip, MediaItem } from '../model/types.ts';
import { animated } from '../timeline/ease.ts';
import { hasRamp, sourceTime } from '../timeline/clip.ts';
import { trackOf, type CompiledProject, type PlacedClip } from '../timeline/compile.ts';
import { Biquad, Leveler, Limiter, RATE, soundEffect, stereo, type SoundEffect, type Stereo } from './dsp.ts';
import { Player, samplesOf, type SampleSource, type Travel } from './stretch.ts';

/**
 * Mixes the sound of a project. The preview and the export run this same code,
 * block after block, on the same samples.
 */

export type PcmVariant = 'plain' | 'clean';

export interface PcmProvider {
  /** Fills `out` with 48 kHz samples. Returns false if some are not loaded yet. */
  read(mediaId: string, variant: PcmVariant, from: number, count: number, out: Stereo): boolean;
}

interface Segment {
  item: Clip | AudioItem;
  /** Timeline samples. */
  s0: number;
  s1: number;
}

interface VoicePlan {
  media: MediaItem;
  variant: PcmVariant;
  track: string;
  segments: Segment[];
  /** First and last sample that is heard, including crossfades. */
  s0: number;
  s1: number;
  /** Crossfades of transitions. */
  enter: { a: number; b: number } | null;
  leave: { a: number; b: number } | null;
  trackGain: number;
  /** Lets quiet others down while it speaks, or gets quieter itself. */
  speech: boolean;
  duck: boolean;
  tail: number;
}

const BLOCK = 256;
const PREROLL = Math.round(RATE * 0.35);
const DECLICK_IN = 48;
const DECLICK_OUT = 96;
/** Half the length of the tiny crossfade at a jump inside one recording. */
const JOINT = 480;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Cuts inside one continuous recording must not be heard, so they become one voice. */
function continues(a: Clip | AudioItem, b: Clip | AudioItem, gap: number): boolean {
  if (a.mediaId !== b.mediaId || Math.abs(gap) > 2e-4 || hasRamp(a) || hasRamp(b)) return false;
  if ((a.speed ?? 1) !== (b.speed ?? 1) || !!a.reverse !== !!b.reverse || (a.keepPitch ?? true) !== (b.keepPitch ?? true) || !!a.muted !== !!b.muted) return false;
  if (Math.abs(a.reverse ? a.in - b.out : a.out - b.in) > 2e-4) return false;
  return same(a.audio, b.audio);
}

/** A jump inside one recording: the background or a held note must not tick there. */
const jumps = (a: Clip | AudioItem, b: Clip | AudioItem, gap: number): boolean =>
  a.mediaId === b.mediaId && Math.abs(gap) <= 2e-4 && a.fadeOut === 0 && b.fadeIn === 0;

function planVoices(c: CompiledProject): VoicePlan[] {
  const { project } = c;
  const keys = new Set<string>(['main', ...c.overlays.map((o) => o.track), ...c.audio.map((a) => a.track)]);
  const solo = [...keys].some((k) => trackOf(project, k).solo);
  const heard = (track: string) => {
    const state = trackOf(project, track);
    return state.muted || (solo && !state.solo) ? 0 : state.volume ?? 1;
  };
  const plans: VoicePlan[] = [];
  const last = new Map<string, { plan: VoicePlan; end: number; item: Clip | AudioItem }>();

  const add = (item: Clip | AudioItem, media: MediaItem, start: number, end: number, track: string, placed: PlacedClip | null) => {
    const trackGain = heard(track);
    if (!media.hasAudio || item.muted || trackGain <= 0) {
      last.delete(track);
      return;
    }
    const s0 = samplesOf(start);
    const s1 = samplesOf(end);
    const crossIn = placed?.enter?.from ? placed.enter : null;
    const crossOut = placed?.leave ?? null;
    const before = last.get(track);
    if (before && !crossIn && continues(before.item, item, start - before.end)) {
      before.plan.segments.push({ item, s0, s1 });
      before.plan.s1 = crossOut ? samplesOf(crossOut.t1) : s1;
      before.plan.leave = crossOut ? { a: samplesOf(crossOut.t0), b: samplesOf(crossOut.t1) } : null;
      last.set(track, { plan: before.plan, end, item });
      return;
    }
    const audio: AudioProps = item.audio ?? {};
    const isAudioItem = placed === null;
    let enter = crossIn ? { a: samplesOf(crossIn.t0), b: samplesOf(crossIn.t1) } : null;
    const leave = crossOut ? { a: samplesOf(crossOut.t0), b: samplesOf(crossOut.t1) } : null;
    if (before && !enter && !before.plan.leave && jumps(before.item, item, start - before.end)) {
      enter = { a: s0 - JOINT, b: s0 + JOINT };
      before.plan.leave = enter;
      before.plan.s1 = enter.b;
    }
    const plan: VoicePlan = {
      media, track, variant: audio.denoise ? 'clean' : 'plain', trackGain,
      segments: [{ item, s0, s1 }],
      s0: enter ? enter.a : s0,
      s1: leave ? leave.b : s1,
      enter,
      leave,
      speech: !audio.duck && (isAudioItem ? audio.role === 'voice' : audio.role === undefined || audio.role === 'voice'),
      duck: !!audio.duck,
      tail: Math.round((audio.effect && (audio.effectAmount ?? 0.6) > 0 ? soundEffect(audio.effect)?.tail ?? 0 : 0) * RATE),
    };
    plans.push(plan);
    last.set(track, { plan, end, item });
  };

  for (const clip of c.main) add(clip.heard.item, clip.heard.media, clip.start, clip.end, clip.track, clip);
  last.clear();
  for (const clip of c.overlays) add(clip.heard.item, clip.heard.media, clip.start, clip.end, clip.track, clip);
  last.clear();
  for (const a of [...c.audio].sort((x, y) => x.start - y.start)) add(a.item, a.media, a.start, a.end, a.track, null);
  return plans;
}

/** Equaliser, voice clean-up and effect of one voice. */
class Strip {
  private leveler: Leveler | null;
  private filters: Biquad[] = [];
  private effect: SoundEffect | null;
  private left = 1;
  private right = 1;

  constructor(audio: AudioProps) {
    this.leveler = audio.enhance ? new Leveler() : null;
    if (audio.low) this.filters.push(new Biquad('lowshelf', 140, 0.7071, audio.low * 15));
    if (audio.mid) this.filters.push(new Biquad('peak', 1200, 0.6, audio.mid * 12));
    if (audio.high) this.filters.push(new Biquad('highshelf', 6500, 0.7071, audio.high * 15));
    const info = soundEffect(audio.effect);
    const amount = audio.effectAmount ?? 0.6;
    this.effect = info && amount > 0 ? info.make(amount) : null;
    const pan = Math.max(-1, Math.min(1, audio.pan ?? 0));
    // The side it moves to stays as loud as it was.
    this.left = pan > 0 ? 1 - pan : 1;
    this.right = pan < 0 ? 1 + pan : 1;
  }

  before(b: Stereo, n: number): void {
    this.leveler?.process(b, n);
    for (const f of this.filters) f.process(b, n);
  }

  after(b: Stereo, n: number): void {
    this.effect?.process(b, n);
    const { left, right } = this;
    if (left === 1 && right === 1) return;
    for (let i = 0; i < n; i++) {
      // What leaves one side is folded into the other, so nothing gets lost.
      const l = b.l[i];
      const r = b.r[i];
      b.l[i] = left < 1 ? l * left : l + r * (1 - right) * 0.5;
      b.r[i] = right < 1 ? r * right : r + l * (1 - left) * 0.5;
    }
  }
}

class Voice {
  readonly plan: VoicePlan;
  private player: Player;
  private strip: Strip;
  private at = NaN;
  private buffer = stereo(BLOCK);
  private origin: number;

  constructor(plan: VoicePlan, source: SampleSource) {
    this.plan = plan;
    const { item, s0 } = plan.segments[0];
    const pitch = 2 ** ((item.audio?.pitch ?? 0) / 12);
    const speed = item.speed ?? 1;
    const plain = !hasRamp(item) && Math.abs(speed - 1) < 1e-6;
    const inSample = samplesOf(item.reverse ? item.out : item.in);
    const travel: Travel = {
      at: plain ? (local) => (item.reverse ? inSample - local : inSample + local) : (local) => sourceTime(item, local / RATE) * RATE,
      direction: item.reverse ? -1 : 1,
      plain, pitch, keepPitch: item.keepPitch ?? true,
    };
    this.player = new Player(source, travel);
    this.strip = new Strip(item.audio ?? {});
    this.origin = s0;
  }

  private gainAt(sample: number): number {
    const { segments, enter, leave, s0, s1 } = this.plan;
    let seg = segments[segments.length - 1];
    for (const s of segments) if (sample < s.s1) { seg = s; break; }
    const { item } = seg;
    const local = (sample - seg.s0) / RATE;
    const left = (seg.s1 - sample) / RATE;
    let gain = Math.max(0, animated(item.keys, 'volume', local, item.volume));
    if (item.fadeIn > 0 && local < item.fadeIn) gain *= Math.max(0, local / item.fadeIn);
    if (item.fadeOut > 0 && left < item.fadeOut) gain *= Math.max(0, left / item.fadeOut);
    if (enter) { if (sample < enter.b) gain *= Math.sin((Math.max(0, sample - enter.a) / (enter.b - enter.a)) * (Math.PI / 2)); }
    else if (sample < s0 + DECLICK_IN && segments[0].item.in > 0) gain *= (sample - s0) / DECLICK_IN;
    if (leave) { if (sample > leave.a) gain *= Math.cos((Math.min(leave.b - leave.a, sample - leave.a) / (leave.b - leave.a)) * (Math.PI / 2)); }
    else if (sample > s1 - DECLICK_OUT) gain *= Math.max(0, (s1 - sample) / DECLICK_OUT);
    return gain * this.plan.trackGain;
  }

  /** Adds n samples (at most one block) of this voice, starting at timeline sample `from`. */
  mix(from: number, n: number, into: Stereo, key: Stereo | null): void {
    const { plan, buffer, player, strip } = this;
    if (from >= plan.s1 + plan.tail || from + n <= plan.s0) return;
    if (this.at !== from) this.warmUp(Math.max(from, plan.s0));
    buffer.l.fill(0);
    buffer.r.fill(0);
    const a = Math.max(0, plan.s0 - from);
    const b = Math.min(n, plan.s1 - from);
    if (b > a) player.render(from + a - this.origin, b - a, buffer, a);
    strip.before(buffer, n);
    if (b > a) {
      // Gain changes in small straight steps; block edges always hit cuts exactly.
      const STEP = 32;
      for (let i = a; i < b; i += STEP) {
        const m = Math.min(STEP, b - i);
        const g0 = this.gainAt(from + i);
        const g1 = this.gainAt(from + i + m - 1);
        const slope = m > 1 ? (g1 - g0) / (m - 1) : 0;
        for (let k = 0; k < m; k++) {
          const g = g0 + slope * k;
          buffer.l[i + k] *= g;
          buffer.r[i + k] *= g;
        }
      }
    }
    if (b < n) {
      buffer.l.fill(0, Math.max(a, b), n);
      buffer.r.fill(0, Math.max(a, b), n);
    }
    strip.after(buffer, n);
    for (let i = 0; i < n; i++) {
      into.l[i] += buffer.l[i];
      into.r[i] += buffer.r[i];
    }
    if (key) for (let i = 0; i < n; i++) {
      key.l[i] += buffer.l[i];
      key.r[i] += buffer.r[i];
    }
    this.at = from + n;
  }

  /** Lets filters and the leveler settle on the sound just before. */
  private warmUp(from: number): void {
    const { item } = this.plan.segments[0];
    this.strip = new Strip(item.audio ?? {});
    if (!item.audio || (!item.audio.enhance && !item.audio.effect && !item.audio.low && !item.audio.mid && !item.audio.high)) return;
    const { buffer } = this;
    for (let s = from - PREROLL; s < from; s += BLOCK) {
      const n = Math.min(BLOCK, from - s);
      this.player.render(s - this.origin, n, buffer, 0);
      this.strip.before(buffer, n);
      if (s < this.plan.s0) {
        buffer.l.fill(0, 0, n);
        buffer.r.fill(0, 0, n);
      }
      this.strip.after(buffer, n);
    }
  }
}

/** Lowers music while someone speaks. */
class Ducker {
  private env = 0;
  private gain = 1;
  private hold = 0;
  private depth: number;
  constructor(depth: number) { this.depth = depth; }
  process(bus: Stereo, key: Stereo, n: number): void {
    let power = 0;
    for (let i = 0; i < n; i++) power += key.l[i] * key.l[i] + key.r[i] * key.r[i];
    this.env += (Math.sqrt(power / (2 * n)) - this.env) * 0.25;
    const seconds = n / RATE;
    if (this.env > 0.0125) this.hold = 0.35;
    else this.hold = Math.max(0, this.hold - seconds);
    const wanted = this.hold > 0 ? 1 - this.depth : 1;
    const from = this.gain;
    this.gain += (wanted - from) * (1 - Math.exp(-seconds / (wanted < from ? 0.09 : 0.35)));
    const slope = (this.gain - from) / n;
    for (let i = 0; i < n; i++) {
      const g = from + slope * i;
      bus.l[i] *= g;
      bus.r[i] *= g;
    }
  }
}

export interface PcmNeed {
  mediaId: string;
  variant: PcmVariant;
  from: number;
  to: number;
}

export class Mixer {
  /** Project samples in total. */
  readonly length: number;
  private plans: VoicePlan[];
  private voices = new Map<VoicePlan, Voice>();
  private provider: PcmProvider;
  private limiter = new Limiter();
  private ducker: Ducker | null;
  private volume: number;
  private position = 0;
  private bus = stereo(BLOCK);
  private duckBus = stereo(BLOCK);
  private key = stereo(BLOCK);
  /** Set when samples were missing since the last call of `takeMissing`. */
  private missing = false;

  constructor(compiled: CompiledProject, provider: PcmProvider) {
    this.provider = provider;
    this.plans = planVoices(compiled);
    this.length = Math.round((compiled.frames / compiled.fps) * RATE);
    const master = compiled.project.master;
    this.volume = master?.volume ?? 1;
    this.ducker = this.plans.some((p) => p.duck) ? new Ducker(Math.min(1, Math.max(0, master?.duckAmount ?? 0.7))) : null;
    this.seek(0);
  }

  get silent(): boolean {
    return this.plans.length === 0;
  }

  takeMissing(): boolean {
    const was = this.missing;
    this.missing = false;
    return was;
  }

  seek(sample: number): void {
    this.voices.clear();
    this.limiter = new Limiter();
    this.position = Math.round(sample);
    // The limiter answers late by a fixed time, which is skipped here.
    const lead = stereo(Limiter.LATENCY);
    this.advance(Limiter.LATENCY, lead, 0);
  }

  /** The next `count` samples. */
  render(count: number, out: Stereo = stereo(count)): Stereo {
    for (let done = 0; done < count; done += BLOCK) this.advance(Math.min(BLOCK, count - done), out, done);
    return out;
  }

  private advance(n: number, out: Stereo, at: number): void {
    const { bus, duckBus, key, ducker, volume } = this;
    bus.l.fill(0);
    bus.r.fill(0);
    if (ducker) for (const b of [duckBus, key]) { b.l.fill(0); b.r.fill(0); }
    const from = this.position;
    for (const plan of this.plans) {
      if (from + n <= plan.s0 || from >= plan.s1 + plan.tail) {
        if (from >= plan.s1 + plan.tail) this.voices.delete(plan);
        continue;
      }
      let voice = this.voices.get(plan);
      if (!voice) {
        const { media, variant } = plan;
        voice = new Voice(plan, { read: (start, count, into) => { if (!this.provider.read(media.id, variant, start, count, into)) this.missing = true; } });
        this.voices.set(plan, voice);
      }
      voice.mix(from, n, ducker && plan.duck ? duckBus : bus, ducker && plan.speech ? key : null);
    }
    if (ducker) {
      ducker.process(duckBus, key, n);
      for (let i = 0; i < n; i++) { bus.l[i] += duckBus.l[i]; bus.r[i] += duckBus.r[i]; }
    }
    if (volume !== 1) for (let i = 0; i < n; i++) { bus.l[i] *= volume; bus.r[i] *= volume; }
    // Nothing is heard after the end of the project.
    const end = this.length - from;
    if (end < n) { bus.l.fill(0, Math.max(0, end), n); bus.r.fill(0, Math.max(0, end), n); }
    this.limiter.process(bus, n);
    out.l.set(bus.l.subarray(0, n), at);
    out.r.set(bus.r.subarray(0, n), at);
    this.position += n;
  }

  /** Parts of files that are played between two moments, for loading ahead. */
  needs(from: number, to: number): PcmNeed[] {
    const list: PcmNeed[] = [];
    for (const plan of this.plans) {
      const a = Math.max(from, plan.s0);
      const b = Math.min(to, plan.s1);
      if (b <= a) continue;
      const { item, s0 } = plan.segments[0];
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k <= 8; k++) {
        const s = sourceTime(item, (a + ((b - a) * k) / 8 - s0) / RATE) * RATE;
        lo = Math.min(lo, s);
        hi = Math.max(hi, s);
      }
      const top = (plan.media.duration ?? 0) * RATE;
      lo = Math.max(0, Math.floor(lo - PREROLL - 8192));
      hi = Math.min(Math.ceil(top) + 1, Math.ceil(hi + 16384));
      if (hi > lo) list.push({ mediaId: plan.media.id, variant: plan.variant, from: lo, to: hi });
    }
    return list;
  }
}
