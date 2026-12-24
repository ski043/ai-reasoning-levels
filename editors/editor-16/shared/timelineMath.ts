import type { AudioClip, Clip, ClipFilters, OverlayClip, ProjectData, TransitionType } from './types.js';

export function getClipSpeed(clip: { speed?: number }): number {
  const s = clip.speed;
  if (typeof s === 'number' && Number.isFinite(s) && s >= 0.25 && s <= 4) {
    return s;
  }
  return 1;
}

export function getClipDuration(clip: { in: number; out: number; speed?: number }): number {
  return Math.max(0, (clip.out - clip.in) / getClipSpeed(clip));
}

export function getClipEnd(clip: { start: number; in: number; out: number; speed?: number }): number {
  return clip.start + getClipDuration(clip);
}

export function getProjectDuration(project: ProjectData): number {
  let maxEnd = 0;
  for (const c of project.clips) {
    const end = getClipEnd(c);
    if (end > maxEnd) maxEnd = end;
  }
  for (const a of project.audio) {
    const end = getClipEnd(a);
    if (end > maxEnd) maxEnd = end;
  }
  for (const t of project.titles) {
    if (t.end > maxEnd) maxEnd = t.end;
  }
  if (project.overlays) {
    for (const o of project.overlays) {
      const end = getClipEnd(o);
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd;
}

export function getFadeFactor(
  localTime: number,
  duration: number,
  fadeIn: number,
  fadeOut: number
): number {
  if (duration <= 0) return 0;
  let factor = 1;
  const fIn = Math.max(0, Math.min(fadeIn, duration));
  const fOut = Math.max(0, Math.min(fadeOut, duration));
  if (fIn > 0 && localTime < fIn) {
    factor = Math.min(factor, Math.max(0, localTime / fIn));
  }
  if (fOut > 0 && localTime > duration - fOut) {
    factor = Math.min(factor, Math.max(0, (duration - localTime) / fOut));
  }
  return Math.max(0, Math.min(1, factor));
}

export function getSourceTime(
  timelineTime: number,
  clip: { start: number; in: number; out: number; speed?: number }
): number {
  const local = timelineTime - clip.start;
  const src = clip.in + local * getClipSpeed(clip);
  return Math.max(clip.in, Math.min(clip.out, src));
}

export function formatTimecode(seconds: number, fps = 30): string {
  const s = Math.max(0, seconds);
  const totalFrames = Math.floor(s * fps + 1e-6);
  const frames = totalFrames % Math.max(1, Math.round(fps));
  const totalSeconds = Math.floor(totalFrames / Math.max(1, Math.round(fps)));
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60) % 60;
  const hrs = Math.floor(totalSeconds / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
  }
  return `${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatShortDuration(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const tenths = Math.floor((s % 1) * 10);
  if (mins > 0) {
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }
  return `${secs}.${tenths}s`;
}

export function hasNonDefaultFilters(f?: ClipFilters): boolean {
  if (!f) return false;
  return (
    Math.abs(f.brightness ?? 0) > 1e-4 ||
    Math.abs(f.contrast ?? 0) > 1e-4 ||
    Math.abs(f.saturation ?? 0) > 1e-4 ||
    Math.abs(f.temperature ?? 0) > 1e-4 ||
    (f.blur ?? 0) > 1e-4 ||
    (f.vignette ?? 0) > 1e-4
  );
}

export interface ColorPreset {
  id: string;
  name: string;
  filters: ClipFilters;
  swatch: [string, string];
}

export const COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'neutral',
    name: 'Original',
    filters: { brightness: 0, contrast: 0, saturation: 0, temperature: 0, blur: 0, vignette: 0, preset: 'neutral' },
    swatch: ['#64748b', '#94a3b8'],
  },
  {
    id: 'cinematic-warm',
    name: 'Cinematic Warm',
    filters: { brightness: -0.03, contrast: 0.18, saturation: 0.1, temperature: 0.25, blur: 0, vignette: 0.35, preset: 'cinematic-warm' },
    swatch: ['#d97706', '#7c2d12'],
  },
  {
    id: 'crisp-vlog',
    name: 'Crisp Vlog',
    filters: { brightness: 0.05, contrast: 0.12, saturation: 0.18, temperature: 0.05, blur: 0, vignette: 0.1, preset: 'crisp-vlog' },
    swatch: ['#38bdf8', '#f59e0b'],
  },
  {
    id: 'moody-teal',
    name: 'Moody Cool',
    filters: { brightness: -0.06, contrast: 0.22, saturation: -0.1, temperature: -0.35, blur: 0, vignette: 0.45, preset: 'moody-teal' },
    swatch: ['#0f766e', '#1e293b'],
  },
  {
    id: 'film-fade',
    name: 'Film Fade',
    filters: { brightness: 0.04, contrast: -0.12, saturation: -0.18, temperature: 0.15, blur: 0, vignette: 0.3, preset: 'film-fade' },
    swatch: ['#a8a29e', '#78716c'],
  },
  {
    id: 'noir-bw',
    name: 'High Contrast B&W',
    filters: { brightness: -0.02, contrast: 0.35, saturation: -1, temperature: 0, blur: 0, vignette: 0.4, preset: 'noir-bw' },
    swatch: ['#18181b', '#e4e4e7'],
  },
  {
    id: 'vivid-pop',
    name: 'Vivid Pop',
    filters: { brightness: 0.04, contrast: 0.2, saturation: 0.45, temperature: 0.08, blur: 0, vignette: 0.05, preset: 'vivid-pop' },
    swatch: ['#ec4899', '#8b5cf6'],
  },
];

export const TRANSITION_OPTIONS: { type: TransitionType; label: string; description: string }[] = [
  { type: 'none', label: 'None', description: 'Hard cut' },
  { type: 'dissolve', label: 'Cross Dissolve', description: 'Smooth opacity blend' },
  { type: 'fadeBlack', label: 'Fade Through Black', description: 'Dip cleanly to black' },
  { type: 'wipeLeft', label: 'Wipe Left', description: 'Reveal from right to left' },
  { type: 'wipeRight', label: 'Wipe Right', description: 'Reveal from left to right' },
  { type: 'slideLeft', label: 'Slide Left', description: 'Incoming clip pushes in' },
  { type: 'slideRight', label: 'Slide Right', description: 'Incoming clip slides right' },
  { type: 'zoomIn', label: 'Zoom Dissolve', description: 'Punchy zoom transition' },
];

export function sortClipsByStart<T extends { start: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.start - b.start);
}

/**
 * Checks whether main-track clips overlap (strictly > epsilon).
 */
export function findClipOverlap(clips: Clip[]): [Clip, Clip] | null {
  const sorted = sortClipsByStart(clips);
  const EPS = 1e-3;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (getClipEnd(a) > b.start + EPS) {
      return [a, b];
    }
  }
  return null;
}

/**
 * Finds the nearest non-overlapping start position for a clip moved to targetStart on main track.
 */
export function resolveMainTrackPosition(
  clips: Clip[],
  movingId: string,
  targetStart: number,
  duration: number
): number {
  const others = sortClipsByStart(clips.filter((c) => c.id !== movingId));
  let start = Math.max(0, targetStart);

  // Check if placement at `start` overlaps any other clip
  const overlaps = (pos: number) =>
    others.some((o) => pos < getClipEnd(o) - 1e-4 && pos + duration > o.start + 1e-4);

  if (!overlaps(start)) return start;

  // Candidate non-overlapping slots: right before or right after each clip, plus 0 and end
  const candidates: number[] = [0];
  for (const o of others) {
    candidates.push(Math.max(0, o.start - duration));
    candidates.push(getClipEnd(o));
  }

  let best = start;
  let bestDist = Infinity;
  for (const cand of candidates) {
    if (cand >= 0 && !overlaps(cand)) {
      const dist = Math.abs(cand - start);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
  }
  return best;
}

export function getActiveItemsAtTime<T extends { start: number; in: number; out: number; speed?: number }>(
  items: T[],
  time: number
): T[] {
  return items.filter((item) => time >= item.start - 1e-6 && time < getClipEnd(item) - 1e-6);
}

export type AnyTimedClip = Clip | AudioClip | OverlayClip;
