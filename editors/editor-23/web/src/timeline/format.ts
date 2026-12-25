// Timecodes, durations and ruler steps.

const pad = (n: number) => String(n).padStart(2, '0');

/** MM:SS:FF, with hours in front when needed */
export function timecode(t: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps));
  // count whole project frames, then read them on the nominal (rounded) rate
  const total = Math.max(0, Math.floor(t * fps + 1e-3));
  const f = total % rate;
  const s = Math.floor(total / rate);
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f)}`;
}

/** short human length: 0.40s, 4.2s, 1:05, 1:02:03 */
export function shortDuration(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < 10) return `${s.toFixed(s < 1 ? 2 : 1)}s`;
  if (s < 59.95) return `${s.toFixed(1)}s`;
  const whole = Math.round(s);
  const h = Math.floor(whole / 3600), m = Math.floor(whole / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(whole % 60)}` : `${m}:${pad(whole % 60)}`;
}

/**
 * Reads what people type into a time field: "12.5", "1:23", "01:23:12" (minutes, seconds,
 * frames), "1:01:23:12", "90f", and "+2" or "-10f" relative to `current`.
 */
export function parseTime(text: string, fps: number, current: number): number | null {
  let s = text.trim().replace(',', '.');
  if (!s) return null;
  let sign = 0;
  if (s[0] === '+' || s[0] === '-') {
    sign = s[0] === '+' ? 1 : -1;
    s = s.slice(1).trim();
  }
  let value: number;
  if (/^\d+f$/i.test(s)) value = parseInt(s, 10) / fps;
  else if (/^(\d+(\.\d*)?|\.\d+)s?$/i.test(s)) value = parseFloat(s);
  else if (/^\d+(:\d+){1,3}(\.\d+)?$/.test(s)) {
    const parts = s.split(':').map(Number);
    const rate = Math.max(1, Math.round(fps));
    if (parts.length === 2) value = parts[0] * 60 + parts[1];
    else {
      const frames = parts.pop()!;
      let secs = 0;
      for (const p of parts) secs = secs * 60 + p;
      value = (secs * rate + frames) / fps;
    }
  } else return null;
  const t = sign ? current + sign * value : value;
  return Math.max(0, t);
}

export interface RulerSteps {
  /** seconds between labelled ticks */
  major: number;
  /** seconds between small ticks */
  minor: number;
}

export function rulerSteps(zoom: number, fps: number, minLabelPx = 84): RulerSteps {
  const f = 1 / fps;
  const rate = Math.round(fps);
  const frames: [number, number][] = [1, 2, 5, 10, 15].filter((n) => n < rate).map((n) => [n * f, f]);
  const seconds: [number, number][] = [
    [1, 0.2], [2, 0.5], [5, 1], [10, 2], [15, 5], [30, 5], [60, 10], [120, 30], [300, 60],
    [600, 120], [900, 300], [1800, 600], [3600, 600], [7200, 1800],
  ];
  const all = [...frames, ...seconds];
  const found = all.find(([major]) => major * zoom >= minLabelPx) ?? all[all.length - 1];
  let [major, minor] = found;
  // small ticks closer than 6 px are noise
  if (minor * zoom < 6) minor = major / 2 * zoom >= 6 ? major / 2 : major;
  return { major, minor };
}

export function rulerLabel(t: number, major: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps));
  const total = Math.round(t * fps);
  const frame = total % rate;
  const s = Math.floor(total / rate);
  if (major < 1 && frame) return `${frame}f`;
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
