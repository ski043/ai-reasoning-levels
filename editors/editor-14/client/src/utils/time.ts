import type { ClipItem } from '../../../shared/types.js';

export function formatTimecode(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatDurationShort(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'IMG';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins > 0) return `${mins}:${String(secs).padStart(2, '0')}`;
  return `${seconds.toFixed(1)}s`;
}

export function roundTime(t: number): number {
  return Math.round(t * 1000) / 1000;
}

export function genId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Given a desired start time for a clip of duration `dur`, find the closest
 * non-overlapping start time >= 0 against `otherClips`.
 */
export function resolveNonOverlappingStart(
  desiredStart: number,
  dur: number,
  otherClips: ClipItem[]
): number {
  const sorted = [...otherClips].sort((a, b) => a.start - b.start);
  let start = Math.max(0, desiredStart);

  // Check if [start, start + dur] overlaps any clip
  const overlaps = (s: number) =>
    sorted.some((c) => {
      const cEnd = c.start + (c.out - c.in);
      return s < cEnd - 0.0005 && s + dur > c.start + 0.0005;
    });

  if (!overlaps(start)) return roundTime(start);

  // Generate candidate positions: 0, right before each clip, right after each clip
  const candidates: number[] = [0];
  for (const c of sorted) {
    const cEnd = c.start + (c.out - c.in);
    candidates.push(cEnd);
    if (c.start - dur >= 0) candidates.push(c.start - dur);
  }

  let best = sorted.length > 0 ? sorted[sorted.length - 1].start + (sorted[sorted.length - 1].out - sorted[sorted.length - 1].in) : 0;
  let bestDist = Infinity;

  for (const cand of candidates) {
    if (cand < 0) continue;
    if (!overlaps(cand)) {
      const d = Math.abs(cand - start);
      if (d < bestDist) {
        bestDist = d;
        best = cand;
      }
    }
  }
  return roundTime(best);
}
