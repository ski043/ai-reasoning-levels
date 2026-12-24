// Times, sizes and formats as people say them, and one name for each thing.
import { FORMATS } from '../edit/ops';
import { UNREACHABLE } from '../state/api';
import type { SaveState } from '../state/store';

/**
 * What the same thing is called wherever it appears: on buttons, in windows, in messages and in the history. Tracks are
 * named by rowName() in timeline/layout.ts ("Layer 3", "Sound 1"), frame rates by fpsText().
 */
export const NAMES = {
  /** Width and height of the video. "Format" is the type of an exported file. */
  size: 'Size',
  /** How a picture sits in the video. */
  whole: 'Whole', fill: 'Fill', stretch: 'Stretch',
  beats: 'Detect beats', pauses: 'Remove pauses', loudness: 'Match YouTube loudness',
  /** Anything visible that is not on the main track: a second camera, a logo, a shape. */
  upper: 'item on top', uppers: 'items on top',
} as const;

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });
const dayOfYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

type When = string | number | Date;
export const clockTime = (t: When): string => clock.format(new Date(t));

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** "Today", "Yesterday", "12 March", "12 March 2025". */
export function dayName(t: When, now = new Date()): string {
  const d = new Date(t), days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return (d.getFullYear() === now.getFullYear() ? day : dayOfYear).format(d);
}

/** "1 clip", "2 clips". `many`: when that is not the word with an s. */
export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;

/** "just now", "5 minutes ago", "yesterday", "12 March". */
export function timeAgo(t: When, now = new Date()): string {
  const s = Math.max(0, (now.getTime() - new Date(t).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3570) return `${plural(Math.max(1, Math.round(s / 60)), 'minute')} ago`;
  const name = dayName(t, now);
  if (name === 'Today' || s < 6 * 3600) return `${plural(Math.round(s / 3600), 'hour')} ago`;
  if (name === 'Yesterday') return 'yesterday';
  return s < 7 * 86_400 ? `${Math.round(s / 86_400)} days ago` : name;
}

/** Bytes as "850 KB", "12.4 MB", "1.2 GB". */
export function fileSize(bytes: number): string {
  if (bytes === 0) return '0 KB';
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  const [n, unit] = bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB'];
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${unit}`;
}

/** "40 %". Rounded down, so that nothing is said to be complete before it is. */
export const percentText = (part: number): string => `${Math.floor(part * 100 + 1e-6)} %`;

/** What is left, rounded so that it does not jump: "less than a minute", "about 4 minutes". */
export function timeLeft(seconds: number): string {
  if (seconds < 10) return 'a few seconds left';
  if (seconds < 55) return `about ${Math.ceil(seconds / 10) * 10} seconds left`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${plural(Math.max(1, minutes), 'minute')} left`;
  // Rounded before it is taken apart, or 1:58 would be "1 hour 60 minutes".
  const fives = Math.round(minutes / 5) * 5, rest = fives % 60;
  return `about ${plural(Math.floor(fives / 60), 'hour')}${rest ? ` ${rest} minutes` : ''} left`;
}

const RATIOS: [number, number][] = [[16, 9], [9, 16], [1, 1], [4, 5], [4, 3], [3, 4], [21, 9], [3, 2], [2, 3], [2, 1], [5, 4], [17, 9]];
/** "16:9", "9:16", or "1.85:1" for anything unusual. */
export function aspectName(width: number, height: number): string {
  const r = width / height, hit = RATIOS.find(([a, b]) => Math.abs(r / (a / b) - 1) < 0.02);
  return hit ? hit.join(':') : `${r.toFixed(2)}:1`;
}
export const sizeText = (width: number, height: number): string => `${width} × ${height}`;
/** Name of a known format, or its aspect ratio. */
export const formatName = (width: number, height: number): string => FORMATS.find((f) => f.width === width && f.height === height)?.label ?? aspectName(width, height);
/** 30, 29.97, 23.976 */
export const fpsText = (fps: number): string => `${Number(fps.toFixed(3))} fps`;

/** Why the server does not save although it answers, for example because its disk is full. null: it does not answer, or all is well. */
export const troubleOf = (s: SaveState): string | null => (s.state === 'offline' && s.message && !s.message.startsWith(UNREACHABLE.split('.')[0]) ? s.message : null);
