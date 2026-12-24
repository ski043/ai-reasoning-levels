import { OnsetMeter, TONE_VALUES, TONES_PER_SECOND } from '../../shared/audio/analysis.ts';
import { HttpError } from '../errors.ts';
import { soundList } from '../sounds.ts';
import { analyse } from './analysis.ts';
import { around, match, RATE } from './alike.ts';
import type { StoredMedia } from './library.ts';

/**
 * Makes music longer or shorter without anybody noticing: on a beat it goes on
 * at another place that sounds the same. All times are seconds of the file.
 */

export interface Piece { from: number; to: number }
export interface Fit { pieces: Piece[]; /** Closes the last small gap. Nobody hears a tempo that differs by one percent. */ speed: number }

/** Beats before and after a jump that are compared. */
const AROUND = 8;
const MOST_SPEED = 0.015;

/** How different two moments sound, from 0. */
function difference(a: Float32Array, b: Float32Array): number {
  let [ab, aa, bb] = [0, 1e-9, 1e-9];
  for (let k = 0; k < 12; k++) { ab += a[k] * b[k]; aa += a[k] * a[k]; bb += b[k] * b[k]; }
  let tint = 0;
  for (let k = 12; k < TONE_VALUES; k++) tint += Math.abs(a[k] - b[k]);
  return 1 - ab / Math.sqrt(aa * bb) + (tint / 255 / 6) * 2.5;
}

const PER_SECOND = 100;
/** What starts to sound around a moment, for all tones and then again for the low ones. */
async function rhythm(media: StoredMedia, t: number, half: number): Promise<Float32Array[]> {
  // The first moments only warm up the meter.
  const lead = 10;
  const sound = await around(media, t, ((half + lead) * RATE) / PER_SECOND);
  const meter = new OnsetMeter();
  meter.add(sound, sound, sound.length);
  return [meter.flux, meter.low].map((all) => {
    const part = Float32Array.from(all.slice(lead, lead + half * 2));
    const mean = part.reduce((x, y) => x + y, 0) / part.length;
    return part.map((v) => v - mean);
  });
}

/** Moves a jump so that its two sides fit exactly. Beats that were only heard may lie beside the real ones. */
class Aligner {
  private media: StoredMedia;
  private half = 220;
  private most: number;
  private rhythms = new Map<number, Promise<Float32Array[]>>();
  private shifts = new Map<string, Promise<number>>();

  constructor(media: StoredMedia, step: number) {
    this.media = media;
    this.most = Math.round(step * 0.6 * PER_SECOND);
  }

  private rhythm(t: number): Promise<Float32Array[]> {
    let found = this.rhythms.get(t);
    if (!found) this.rhythms.set(t, (found = rhythm(this.media, t, this.half + this.most)));
    return found;
  }

  /** How alike the rhythm is, up to 1, and how much later than `b` it is so. */
  async rough(a: number, b: number): Promise<{ shift: number; score: number }> {
    const { most, half } = this;
    const [x, y] = [await this.rhythm(a), await this.rhythm(b)];
    let best = { shift: 0, score: -Infinity };
    for (let lag = -most; lag <= most; lag++) {
      const score = x.reduce((sum, v, c) => sum + match(v.subarray(most, most + half * 2), y[c], most, 1, lag, lag).score / x.length, 0);
      if (score > best.score) best = { shift: lag / PER_SECOND, score };
    }
    return best;
  }

  fine(a: number, b: number): Promise<number> {
    const key = `${a} ${b}`;
    let found = this.shifts.get(key);
    if (!found) this.shifts.set(key, (found = this.waves(a, b)));
    return found;
  }

  private async waves(a: number, b: number): Promise<number> {
    const [wide, most] = [RATE * 0.2, RATE * 0.02];
    const [x, y] = [await around(this.media, a, wide), await around(this.media, b, wide + most)];
    const near = match(x, y, most, 4).lag;
    return match(x, y, most, 1, Math.max(-most, near - 4), Math.min(most, near + 4)).lag / RATE;
  }
}

export async function fitMusic(media: StoredMedia, wanted: number): Promise<Fit> {
  const length = media.duration ?? 0;
  if (!media.hasAudio || length <= 0) throw new HttpError(400, 'Only sound can be fitted.');
  if (!(wanted > 0 && wanted <= 86400)) throw new HttpError(400, '“length” must be a number of seconds.');
  const finish = (pieces: Piece[]): Fit => {
    const exact = pieces.map((p) => ({ from: Math.max(0, Math.round(p.from * 1e4) / 1e4), to: Math.round(p.to * 1e4) / 1e4 }));
    const speed = exact.reduce((sum, p) => sum + p.to - p.from, 0) / wanted;
    return { pieces: exact, speed: Math.abs(speed - 1) <= MOST_SPEED ? Math.round(speed * 1e6) / 1e6 : 1 };
  };
  if (Math.abs(wanted / length - 1) <= MOST_SPEED) return finish([{ from: 0, to: length }]);

  const { beats: heard, bpm, tone } = await analyse(media);
  const own = soundList().find((s) => s.id === media.details?.library);
  // Built-in music knows its beats. For sound without any, every half second is as good as another.
  const step = own?.bpm ? 60 / own.bpm : bpm ? 60 / bpm : 0.5;
  const beats = own?.bpm || heard.length < 4 * AROUND ? Array.from({ length: Math.floor(length / step) }, (_, i) => i * step) : heard;
  const bar = own?.bar ?? 4;
  const cut: Fit = { pieces: [{ from: 0, to: Math.min(length, wanted) }], speed: 1 };
  if (beats.length < 4 * AROUND || wanted < 24 * step) return cut;

  const frames = Math.floor(tone.length / TONE_VALUES);
  const looks = beats.map((t, i) => {
    const a = Math.min(frames - 1, Math.floor(t * TONES_PER_SECOND));
    const b = Math.max(a + 1, Math.min(frames, Math.floor((beats[i + 1] ?? t + step) * TONES_PER_SECOND)));
    const look = new Float32Array(TONE_VALUES);
    for (let f = a; f < b; f++) for (let k = 0; k < TONE_VALUES; k++) look[k] += tone[f * TONE_VALUES + k] / (b - a);
    return look;
  });
  const parts = new Set((own?.parts ?? []).map((t) => Math.round(t / step)));

  /** The best places to leave from beat `first` on, so that about `target` seconds are added. */
  const jumps = (target: number, first: number, last: boolean): { cost: number; leave: number; enter: number }[] => {
    const slack = Math.max(bar * step, 1.6) * (last ? 1 : 1.5);
    const speedable = wanted * MOST_SPEED;
    const found: { cost: number; leave: number; enter: number }[] = [];
    let near = 0;
    for (let i = first + AROUND; i < beats.length - 2; i++) {
      while (near < beats.length && beats[near] < beats[i] - target - slack) near++;
      for (let j = Math.max(4, near); j < beats.length - 4 && beats[j] <= beats[i] - target + slack; j++) {
        if (Math.abs(i - j) < 4) continue;
        const missing = target - (beats[i] - beats[j]);
        // Too long by more than the speed can hide is not wanted at the end.
        if (last && missing < -speedable) continue;
        let cost = 0;
        let weight = 0;
        for (let o = -AROUND; o < AROUND; o++) {
          const [a, b] = [looks[i + o], looks[j + o]];
          if (!a || !b) continue;
          const w = 1 / (1 + 0.18 * Math.abs(o + 0.5));
          cost += difference(a, b) * w;
          weight += w;
        }
        cost /= weight;
        if ((i - j) % bar) cost += 0.25;
        else if ((i - j) % (bar * 2)) cost += 0.02;
        if (parts.has(i) && parts.has(j)) cost -= 0.03;
        cost += last ? (Math.abs(missing) <= speedable ? 0.03 * (Math.abs(missing) / speedable) : 0.06 + 0.06 * (missing / slack)) : 0.02 * (Math.abs(missing) / slack);
        found.push({ cost, leave: i, enter: j });
      }
    }
    return found.sort((a, b) => a.cost - b.cost).slice(0, own ? 1 : 8);
  };

  // Just before the beat, so its attack belongs to the new part.
  const early = Math.min(0.018, step * 0.06);
  const aligner = new Aligner(media, step);
  const pieces: Piece[] = [];
  let more = wanted - length;
  // The same part is played again as often as needed.
  let loops = more > 0 ? Math.ceil(more / (length * 0.66)) : 1;
  let [from, first] = [0, 0];
  for (; loops > 0; loops--) {
    let best: { cost: number; leave: number; enter: number; shift: number } | null = null;
    for (const c of jumps(more / loops, first, loops === 1)) {
      const { shift, score } = own ? { shift: 0, score: 1 } : await aligner.rough(beats[c.leave], beats[c.enter]);
      const cost = c.cost + (1 - score) * 0.2;
      if (!best || cost < best.cost) best = { ...c, cost, shift };
    }
    if (!best) return pieces.length ? finish([...pieces, { from, to: length }]) : cut;
    if (!own) best.shift += await aligner.fine(beats[best.leave], beats[best.enter] + best.shift);
    const [leave, enter] = [beats[best.leave], beats[best.enter] + best.shift];
    pieces.push({ from, to: leave - early });
    from = enter - early;
    first = best.enter;
    more -= leave - enter;
  }
  return finish([...pieces, { from, to: length }]);
}
