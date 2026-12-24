/** Frame-rate and time helpers shared by the editor, the preview and the export. */

export interface Rational {
  num: number;
  den: number;
}

const NTSC: Record<string, Rational> = {
  '23.98': { num: 24000, den: 1001 },
  '29.97': { num: 30000, den: 1001 },
  '47.95': { num: 48000, den: 1001 },
  '59.94': { num: 60000, den: 1001 },
  '119.88': { num: 120000, den: 1001 },
};

/** Turns 29.97 into 30000/1001 and leaves whole numbers alone. */
export function fpsToRational(fps: number): Rational {
  if (Math.abs(fps - Math.round(fps)) < 1e-6) return { num: Math.round(fps), den: 1 };
  for (const known of Object.values(NTSC)) {
    if (Math.abs(fps - known.num / known.den) < 0.006) return known;
  }
  return { num: Math.round(fps * 1000), den: 1000 };
}

export function exactFps(fps: number): number {
  const r = fpsToRational(fps);
  return r.num / r.den;
}

export function toFrame(time: number, fps: number): number {
  return Math.round(time * exactFps(fps));
}

export function frameToTime(frame: number, fps: number): number {
  return frame / exactFps(fps);
}

/** Moves a time to the nearest frame boundary. */
export function snapToFrame(time: number, fps: number): number {
  return roundTime(frameToTime(toFrame(time, fps), fps));
}

/** Times are stored with microsecond precision, which keeps sums tidy. */
export function roundTime(time: number): number {
  return Math.round(time * 1e6) / 1e6;
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 00:01:07:12, hours:minutes:seconds:frames. */
export function formatTimecode(time: number, fps: number, frames = true): string {
  const rate = Math.max(1, Math.round(fps));
  const total = Math.max(0, toFrame(time, fps));
  const f = total % rate;
  const s = Math.floor(total / rate);
  const two = (n: number) => String(n).padStart(2, '0');
  const head = `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  return frames ? `${head}:${two(f)}` : head;
}

/** 1:07.4 for durations people read. */
export function formatDuration(seconds: number, decimals = 1): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const factor = 10 ** decimals;
  const rounded = Math.round(seconds * factor) / factor;
  const h = Math.floor(rounded / 3600);
  const m = Math.floor(rounded / 60) % 60;
  const s = rounded % 60;
  const secs = s.toFixed(decimals).padStart(decimals ? decimals + 3 : 2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${secs}` : `${m}:${secs}`;
}

/**
 * Reads "1:02:03", "62.5", "1:02:03:12", "+10" frames or "1230" (typed as
 * timecode digits, so 12 seconds and 30 frames).
 */
export function parseTimecode(input: string, fps: number): number | null {
  const text = input.trim().replace(',', '.');
  if (!text) return null;
  if (/^\d+:\d{1,2}:\d{1,2}:\d{1,3}$/.test(text)) {
    const [h, m, s, f] = text.split(':').map(Number);
    return h * 3600 + m * 60 + s + f / exactFps(fps);
  }
  if (/^(\d+:){1,2}\d{1,2}(\.\d+)?$/.test(text)) {
    return text.split(':').map(Number).reduce((sum, part) => sum * 60 + part, 0);
  }
  if (/^\d{3,8}$/.test(text)) {
    const digits = text.padStart(8, '0');
    const [h, m, s, f] = [0, 2, 4, 6].map((i) => Number(digits.slice(i, i + 2)));
    return h * 3600 + m * 60 + s + f / exactFps(fps);
  }
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}
