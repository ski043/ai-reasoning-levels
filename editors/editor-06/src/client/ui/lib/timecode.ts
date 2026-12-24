import { rateValue } from '@shared/timing';

// Timecode counts real seconds plus the frames since the last full second. At 29.97 fps it therefore always agrees
// with the clock, the ruler and YouTube chapters (counted timecode would run 3.6 seconds late after an hour).

const two = (n: number) => String(n).padStart(2, '0');
/** First frame that is on screen at or after second `s`. */
const firstFrameOf = (s: number, rate: number) => Math.ceil(s * rate - 1e-6);

export interface TimecodeParts { hours: number; minutes: number; seconds: number; frames: number }

export function timecodeParts(frame: number, fps: number): TimecodeParts {
  const rate = rateValue(fps);
  const n = Math.max(0, Math.round(frame));
  let s = Math.floor(n / rate + 1e-6);
  if (firstFrameOf(s, rate) > n) s -= 1;
  return { hours: Math.floor(s / 3600), minutes: Math.floor(s / 60) % 60, seconds: s % 60, frames: n - firstFrameOf(s, rate) };
}

/** Frame number → "00:01:23:12" (hours, minutes, seconds, frames). */
export function formatTimecode(frame: number, fps: number): string {
  const p = timecodeParts(frame, fps);
  return [p.hours, p.minutes, p.seconds, p.frames].map(two).join(':');
}

/** Seconds → "0:07", "1:23", "1:02:03"; with `tenths` "0:07.4". For lengths in lists and labels. */
export function formatDuration(seconds: number, tenths = false): string {
  const unit = tenths ? 10 : 1;
  const total = Math.max(0, Math.round(seconds * unit)) / unit;
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60;
  const s = Math.floor(total % 60);
  const rest = tenths ? `.${Math.round((total % 1) * 10)}` : '';
  return h > 0 ? `${h}:${two(m)}:${two(s)}${rest}` : `${m}:${two(s)}${rest}`;
}

/** A place between two frames counts from the last full second, with the unit: "0:17", "0:17 12f". */
export function formatPosition(frame: number, fps: number): string {
  const p = timecodeParts(frame, fps), clock = formatDuration(p.hours * 3600 + p.minutes * 60 + p.seconds);
  return p.frames ? `${clock} ${p.frames}f` : clock;
}

/** A short length or distance: "12f", "2s", "1s 15f", from a minute on "1:05 3f". */
export function formatSpan(frames: number, fps: number): string {
  const p = timecodeParts(Math.abs(frames), fps);
  if (p.hours || p.minutes) return formatPosition(Math.abs(frames), fps);
  return [p.seconds && `${p.seconds}s`, p.frames && `${p.frames}f`].filter(Boolean).join(' ') || '0f';
}

const WITH_UNITS = /^(?:(\d+)h)?(?:(\d+)m(?:in)?)?(?:(\d+(?:\.\d+)?)s(?:ec)?)?(?:(\d+)f(?:r|rames?)?)?$/;
/** Hours are optional. Frames stand behind it with their unit. */
const CLOCK = /^(?:(\d+)[:;])?(\d+)[:;](\d+(?:\.\d+)?)(?: (\d+) ?f(?:r|rames?)?)?$/;
const TIMECODE = /^(\d+)[:;](\d+)[:;](\d+)[:;](\d+)$/;

/** Length in frames of the text after an optional sign, or null. */
function parseLength(text: string, fps: number): number | null {
  const rate = rateValue(fps), frameOf = (s: number) => (Number.isInteger(s) ? firstFrameOf(s, rate) : Math.round(s * rate));
  const compact = text.replaceAll(' ', '');
  if (!compact) return null;
  if (/^\d*\.?\d+$/.test(compact)) return frameOf(Number(compact));
  const found = WITH_UNITS.exec(compact) ?? TIMECODE.exec(text) ?? CLOCK.exec(text);
  if (!found) return null;
  const [h, m, s, f] = found.slice(1).map((n) => Number(n ?? 0));
  return frameOf(h * 3600 + m * 60 + s) + f;
}

export interface TypedTime {
  /** Less than zero after a minus. */
  frames: number;
  /** It began with a sign, so it is a distance and not a place. */
  relative: boolean;
}
/**
 * Every field that takes a time reads it here, so the same text means the same everywhere: "12" and "12.5" are seconds,
 * "1:23" minutes and seconds, "1:02:03" with hours, "90f" frames, "1m20s" and "0:17 12f" are fine too, and all four
 * numbers of "00:01:23:10" are a timecode, which ends with the frames. null: it makes no sense.
 */
export function readTime(input: string, fps: number): TypedTime | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, ' ').replace(',', '.').replace('−', '-');
  const relative = /^[+-]/.test(text), length = parseLength(relative ? text.slice(1).trim() : text, fps);
  return length === null ? null : { frames: text[0] === '-' ? -length : length, relative };
}

/** Frame of a typed position. A leading + or - moves from `current`: "+10", "-15f". */
export function parseTimecode(input: string, fps: number, current = 0): number | null {
  const typed = readTime(input, fps);
  return typed && Math.max(0, typed.relative ? current + typed.frames : typed.frames);
}
