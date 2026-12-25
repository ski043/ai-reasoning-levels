// The frame grid of a video, worked out from the timestamps of its frames. conform.ts puts
// the frames on that grid by rounding each timestamp to the nearest step, so both the rate
// and the position of the grid matter: recorders (webcam, screen, browser, phone) stamp
// frames a few milliseconds early or late, and a grid that is slightly too fine, too coarse
// or half a step off shows some frames twice and others never.
import { conformRate } from './conform.ts';

export interface Timing {
  /** conform rate as an ffmpeg rational */
  rate: string;
  fps: number;
  /**
   * Seconds to move timestamps back by so that they sit in the middle of the grid steps:
   * [from this file time on, shift], ascending. Empty when nothing has to move.
   */
  shift: [number, number][];
}

/** rates that cameras and recorders really use */
const STANDARD = [
  10, 12, 15, 20, 24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60,
  90, 100, 120000 / 1001, 120, 144, 200, 240000 / 1001, 240,
];

const HIGHEST = 242;

/** under this many frames a second one step of the grid is long enough to see: see `fits` */
const SLOW = 23.9;

/** frames on a grid, numbered: `k` is the step of each, `starts` where the grid may jump */
interface Grid {
  fps: number;
  k: number[];
  starts: number[];
  /** where the grid lies in each stretch, in steps; when not given, `align` measures it */
  phases?: number[];
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2;
}

/** the rate of a straight line through (step number, time), one line per stretch */
function fit(t: number[], k: number[], starts: number[]): number {
  let xy = 0, xx = 0;
  for (let s = 0; s < starts.length; s++) {
    const from = starts[s], to = starts[s + 1] ?? t.length;
    let mk = 0, mt = 0;
    for (let i = from; i < to; i++) {
      mk += k[i];
      mt += t[i];
    }
    mk /= to - from;
    mt /= to - from;
    for (let i = from; i < to; i++) {
      xy += (k[i] - mk) * (t[i] - mt);
      xx += (k[i] - mk) ** 2;
    }
  }
  return xy > 0 ? xx / xy : 0;
}

/**
 * A steady rate at which frames are sometimes missing (a busy recorder drops them, a pause
 * leaves a hole): follow the grid from frame to frame.
 */
function withGaps(t: number[]): Grid | null {
  const steps = t.slice(1).map((v, i) => v - t[i]);
  const middle = median(steps);
  const usual = steps.filter((d) => d > middle * 0.5 && d < middle * 1.5);
  if (!usual.length) return null;
  let fps = usual.length / usual.reduce((a, b) => a + b, 0);
  const near = STANDARD.find((r) => Math.abs(r - fps) < r * 0.015);
  if (near) fps = near;
  const k = [0], starts = [0];
  let expected = t[0], ones = 0, collisions = 0, off = 0;
  for (let i = 1; i < t.length; i++) {
    const x = (t[i] - expected) * fps;
    let m = Math.round(x);
    if (m < 1) {
      collisions++;
      m = 1;
    }
    if (m === 1) ones++;
    const error = Math.max(-0.5, Math.min(0.5, x - m));
    off += Math.abs(x - Math.round(x));
    k.push(k[i - 1] + m);
    if (m >= 3) {
      starts.push(i);
      expected = t[i];
    } else expected += m / fps + (error * 0.1) / fps;
  }
  const n = t.length - 1;
  if (collisions > Math.max(1, n * 0.02) || off / n > 0.15 || ones < n * 0.5) return null;
  const fitted = fit(t, k, starts);
  return fitted > 0 ? { fps: fitted, k, starts } : null;
}

/**
 * Every frame there, one per step, however unevenly stamped: each stays within a step of a
 * straight line, and the line does not bend (that would be a changing rate).
 */
function everyFrame(t: number[]): Grid | null {
  const k = t.map((_, i) => i);
  const fps = fit(t, k, [0]);
  if (!(fps > 0)) return null;
  const off = t.map((v, i) => (v - t[0]) * fps - i);
  const chunks: number[] = [];
  let outliers = 0;
  for (let from = 0; from < off.length; from += 60) {
    // a short rest belongs to the chunk before it
    const to = off.length - from < 90 ? off.length : from + 60;
    const part = off.slice(from, to);
    const m = median(part);
    chunks.push(m);
    for (const v of part) if (Math.abs(v - m) > 0.75) outliers++;
    if (to === off.length) break;
  }
  const centre = median(chunks);
  if (outliers > off.length * 0.015 || chunks.some((m) => Math.abs(m - centre) > 0.5)) return null;
  return { fps, k, starts: [0] };
}

/** how far the stamps lie from a grid of `fps`, each stretch where it suits it best */
function misfit(t: number[], grid: Grid, fps: number): number {
  let sum = 0;
  for (let s = 0; s < grid.starts.length; s++) {
    const from = grid.starts[s], to = grid.starts[s + 1] ?? t.length;
    const off: number[] = [];
    for (let i = from; i < to; i++) off.push(t[i] - grid.k[i] / fps);
    const mean = off.reduce((a, b) => a + b, 0) / off.length;
    for (const v of off) sum += (v - mean) ** 2;
  }
  return sum;
}

/** the grid's rate, and how far to move each stretch of frames to sit in the middle of it */
function align(t: number[], grid: Grid, startTime: number): Timing {
  let { rate, fps } = conformRate(grid.fps);
  // snapping to a common rate must not walk the grid away from the frames; each stretch has its
  // own place on the grid, so what counts is the longest one, not the pauses between them
  const longest = grid.starts.reduce((most, from, s) => Math.max(most, t[(grid.starts[s + 1] ?? t.length) - 1] - t[from]), 0);
  const walks = (rate: number) => Math.abs(rate - grid.fps) * longest > 0.5;
  // a short file with uneven stamps cannot tell 29.97 from 30 (and the like). Recorders that
  // stamp unevenly run at whole rates, so the film rate needs clear evidence.
  const whole = Math.round(fps);
  if (!grid.phases && rate.endsWith('/1001') && !walks(whole) && misfit(t, grid, whole) <= misfit(t, grid, fps) * (1 + 9 / t.length)) {
    fps = whole;
    rate = String(whole);
  }
  if (walks(fps)) {
    const milli = Math.round(grid.fps * 1000);
    rate = `${milli}/1000`;
    fps = milli / 1000;
  }
  const wrap = (v: number) => v - Math.round(v);
  const parts: { from: number; phase: number; count: number }[] = [];
  for (let s = 0; s < grid.starts.length; s++) {
    const from = grid.starts[s], to = grid.starts[s + 1] ?? t.length;
    const offsets: number[] = [];
    for (let i = from; i < to; i++) offsets.push((t[i] - startTime) * fps - grid.k[i]);
    const phase = wrap(grid.phases ? grid.phases[s] - startTime * fps : median(offsets));
    const last = parts[parts.length - 1];
    if (last && Math.abs(wrap(phase - last.phase)) < (grid.phases ? 0.05 : 0.15)) {
      // one part: where its grid lies is the mean of all of it
      last.count += to - from;
      last.phase = wrap(last.phase + (wrap(phase - last.phase) * (to - from)) / last.count);
    } else parts.push({ from: t[from] - 0.5 / fps, phase, count: to - from });
  }
  // beyond any real recording: not worth a filter of that size
  if (parts.length > 2000) parts.splice(0, parts.length, parts.reduce((a, b) => (b.count > a.count ? b : a)));
  const shift = parts.map((p): [number, number] => [p.from, Math.abs(p.phase) < 0.03 ? 0 : Math.round((p.phase / fps) * 1e6) / 1e6]);
  return { rate, fps, shift: shift.some(([, s]) => s !== 0) ? shift : [] };
}

/** longer than this many steps of the fastest pace between two frames: nothing was moving */
const STILL = 3.5;

/** where frames follow each other closely, [first, one past the last], at least eight long */
function moving(t: number[], pace: number): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (let i = 1; i <= t.length; i++) {
    if (i < t.length && (t[i] - t[i - 1]) * pace <= STILL) continue;
    if (i - from >= 8) out.push([from, i]);
    from = i;
  }
  return out;
}

/**
 * The fastest pace that is kept up. Stamps a few milliseconds early or late make single
 * intervals look much faster than it is; over many frames that evens out.
 */
function sustained(t: number[], rough: number): number {
  const periods: number[] = [];
  for (const [from, to] of moving(t, rough)) {
    const n = Math.min(60, to - from - 1);
    for (let i = from; i + n < to; i++) periods.push((t[i + n] - t[i]) / n);
  }
  if (!periods.length) return rough;
  periods.sort((a, b) => a - b);
  const quick = periods[Math.floor(periods.length / 20)];
  return 1 / median(periods.filter((p) => p >= quick * 0.97 && p <= quick * 1.03));
}

/**
 * Variable frame rate (screen, browser and phone recordings, a camera that slows down in
 * poor light): the average would drop frames while things move, so take the pace that is
 * reached for at least a tenth of the time.
 */
function variable(t: number[], average: number): number {
  /** the pace of the busiest tenth, looking over `n` intervals at once to even out jitter */
  const fast = (n: number) => {
    const d = t.slice(n).map((v, i) => (v - t[i]) / n).filter((v) => v > 0.0005).sort((a, b) => a - b);
    return d.length >= 4 ? 1 / d[Math.floor(d.length / 10)] : 0;
  };
  const two = fast(2);
  if (!(two > average * 1.04)) return average;
  const kept = sustained(t, two);
  // jittery clocks: a pace close to a common rate means that rate. One a little under it comes
  // from measuring across slower frames too (30 fps going on to 60): the finer grid loses none.
  const common = [24, 25, 30, 50, 60, 120, 240];
  const pace = common.find((r) => Math.abs(kept - r) < r * 0.04) ?? common.find((r) => kept < r && kept > r * 0.85) ?? Math.min(kept, 240);
  // more than 60 frames a second only when it is kept up, not for two stamps close together
  return pace > 62 && fast(6) < pace * 0.85 ? 60 : pace;
}

/**
 * Where the grid lies, from the positions of frames within a step (a circle). Stamps that are
 * off by some milliseconds leave a part of the circle empty, and the grid's boundary belongs
 * in the middle of it: that is surer than their mean, which decides only when no part is.
 */
function phaseOf(positions: number[]): number {
  let sin = 0, cos = 0;
  for (const x of positions) {
    sin += Math.sin(2 * Math.PI * x);
    cos += Math.cos(2 * Math.PI * x);
  }
  const mean = Math.atan2(sin, cos) / (2 * Math.PI);
  const around = positions.map((x) => x - mean - Math.round(x - mean)).sort((a, b) => a - b);
  // the widest gap, the one across the ends included
  let width = around[0] + 1 - around[around.length - 1];
  let at = around[0] - width / 2;
  for (let i = 1; i < around.length; i++) {
    const gap = around[i] - around[i - 1];
    if (gap > width) [width, at] = [gap, around[i - 1] + gap / 2];
  }
  const opposite = at + 0.5 - Math.round(at + 0.5);
  return width >= 0.08 && Math.abs(opposite) < 0.3 ? mean + opposite : mean;
}

/**
 * Which step of a `fps` grid each frame of a variable recording is on. The grid may lie
 * differently in every stretch that moves (and drifts in a long one), so each two seconds
 * or so find their own; frames of still moments go with what came before.
 */
function placed(t: number[], fps: number): Grid | null {
  // a chunk and the frames it may look at to find where its grid lies
  const chunks: [number, number, number, number][] = [];
  for (const [from, to] of moving(t, fps)) {
    for (let at = from; at < to;) {
      const end = to - at < 90 ? to : at + 60;
      chunks.push([at, end, Math.max(from, at - 60), Math.min(to, end + 60)]);
      at = end;
    }
  }
  if (!chunks.length) return null;
  const k: number[] = [];
  const starts: number[] = [];
  const phases: number[] = [];
  chunks.forEach(([from, , low, high], c) => {
    const phase = phaseOf(t.slice(low, high).map((v) => v * fps));
    const first = c === 0 ? 0 : from, end = chunks[c + 1]?.[0] ?? t.length;
    starts.push(first);
    phases.push(phase);
    for (let i = first; i < end; i++) k[i] = Math.round(t[i] * fps - phase);
  });
  return { fps, k, starts, phases };
}

function detect(t: number[], average: number, startTime: number): Timing {
  if (t.length < 8) return { ...conformRate(variable(t, average)), shift: [] };
  const steady = withGaps(t) ?? everyFrame(t);
  if (steady && steady.fps <= HIGHEST) return align(t, steady, startTime);
  const pace = variable(t, average);
  const found = pace === average ? null : placed(t, conformRate(pace).fps);
  return found ? align(t, found, startTime) : { ...conformRate(pace), shift: [] };
}

/** whether every frame is shown within half a step of a 30 fps film of its own time */
function fits(t: number[], { fps, shift }: Timing, startTime: number): boolean {
  return t.every((v) => {
    let by = shift[0]?.[1] ?? 0;
    for (const [from, s] of shift) if (v >= from) by = s;
    return Math.abs(Math.round((v - startTime - by) * fps) / fps - (v - startTime)) <= 1 / 60;
  });
}

/**
 * The grid for a video: `stamps` are the presentation times of its frames in any order,
 * `average` is the rate to fall back on, `startTime` is where the file's time begins.
 */
export function frameTiming(stamps: number[], average: number, startTime: number): Timing {
  const sorted = [...stamps].sort((a, b) => a - b);
  const t = sorted.filter((v, i) => i === 0 || v - sorted[i - 1] > 1e-5);
  const timing = detect(t, average, startTime);
  // a grid of a frame or a few a second only holds frames that come that regularly: pictures
  // of a slideshow that change at any moment would move by up to half a second
  if (timing.fps >= SLOW || fits(t, timing, startTime)) return timing;
  return { ...conformRate(30), shift: [] };
}
