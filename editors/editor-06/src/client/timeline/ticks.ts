// Where the ruler has its lines and numbers.
import { rateValue } from '@shared/timing';
import { formatDuration } from '../ui';

export interface Tick { t: number; label: string | null }

/** Seconds between numbers, and into how many parts the space between them is divided. */
const STEPS: [number, number][] = [[1, 5], [2, 4], [5, 5], [10, 5], [15, 3], [30, 6], [60, 6], [120, 4], [300, 5], [600, 5], [900, 3], [1800, 6], [3600, 6], [7200, 4], [14400, 4]];
const FRAMES = [1, 2, 5, 10, 15];
/** Pixels between numbers, and between lines. */
const ROOM = 88, FRAME_ROOM = 72, LINE = 6;

/** Lines between two moments at a scale. Zoomed far in they are frames, otherwise whole seconds and minutes. */
export function ticksFor(from: number, to: number, pps: number, fps: number): Tick[] {
  const rate = rateValue(fps), start = Math.max(0, from);
  const perNumber = FRAMES.find((n) => n < rate && Math.round(rate) % n === 0 && (n / rate) * pps >= FRAME_ROOM);
  if (perNumber) return frameTicks(start, to, pps, rate, perNumber);
  const [step, parts] = STEPS.find(([s]) => s * pps >= ROOM) ?? STEPS[STEPS.length - 1];
  // Between two seconds the lines are frames that divide a second evenly.
  const minor = step === 1 ? 1 / ([10, 5, 2].find((n) => pps / n >= LINE && Math.round(rate) % n === 0) ?? 1) : (step / parts) * pps >= LINE ? step / parts : step;
  const out: Tick[] = [], every = Math.round(step / minor);
  for (let i = Math.floor(start / minor); i * minor <= to; i++) out.push({ t: i * minor, label: i % every ? null : formatDuration(i * minor) });
  return out;
}

function frameTicks(from: number, to: number, pps: number, rate: number, perNumber: number): Tick[] {
  const out: Tick[] = [], lines = pps / rate >= LINE;
  for (let s = Math.floor(from); s <= to; s++) {
    // At 29.97 fps a second does not begin exactly on a frame. The numbers count from its first one, like timecode.
    const first = Math.ceil(s * rate - 1e-6), next = Math.ceil((s + 1) * rate - 1e-6);
    for (let f = first; f < next; f++) {
      const n = f - first, named = n % perNumber === 0 && next - f > perNumber / 2;
      if (named || lines) out.push({ t: f / rate, label: named ? (n ? `${n}f` : formatDuration(s)) : null });
    }
  }
  return out;
}


