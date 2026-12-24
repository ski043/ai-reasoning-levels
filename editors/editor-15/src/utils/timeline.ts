import type { AudioClip, Clip, MediaItem, OverlayClip, ProjectData, TitleItem } from '../types';

export function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getClipDuration(clip: Pick<Clip, 'in' | 'out' | 'speed'>): number {
  const speed = clip.speed ?? 1;
  return Math.max(0.05, (clip.out - clip.in) / speed);
}

export function getAudioDuration(aud: Pick<AudioClip, 'in' | 'out' | 'speed'>): number {
  const speed = aud.speed ?? 1;
  return Math.max(0.05, (aud.out - aud.in) / speed);
}

export function getProjectDuration(project: ProjectData): number {
  let maxEnd = 0;
  for (const c of project.clips) {
    const end = c.start + getClipDuration(c);
    if (end > maxEnd) maxEnd = end;
  }
  for (const a of project.audio) {
    const end = a.start + getAudioDuration(a);
    if (end > maxEnd) maxEnd = end;
  }
  for (const t of project.titles) {
    if (t.end > maxEnd) maxEnd = t.end;
  }
  for (const o of project.overlayClips ?? []) {
    const end = o.start + (o.out - o.in);
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

export function formatTimecode(seconds: number, fps = 30): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const frames = Math.floor((clamped - Math.floor(clamped)) * fps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(frames).padStart(2, '0')}`;
}

export function formatDurationShort(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'Image';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins > 0) return `${mins}:${String(secs).padStart(2, '0')}`;
  return `${seconds.toFixed(1)}s`;
}

export function roundTime(t: number): number {
  return Math.round(Math.max(0, t) * 1000) / 1000;
}

/**
 * Finds a non-overlapping start position on V1 as close as possible to `desiredStart`.
 * If `desiredStart` overlaps another clip, snaps cleanly to the nearest valid gap or appends after.
 */
export function resolveNonOverlappingStart(
  clips: Clip[],
  movingId: string,
  duration: number,
  desiredStart: number
): number {
  const others = clips
    .filter((c) => c.id !== movingId)
    .map((c) => ({ start: c.start, end: c.start + getClipDuration(c) }))
    .sort((a, b) => a.start - b.start);

  const clamped = Math.max(0, desiredStart);

  // Check if clamped fits cleanly without overlapping any other clip
  const overlaps = (s: number) => others.some((o) => s < o.end - 1e-4 && s + duration > o.start + 1e-4);
  if (!overlaps(clamped)) return roundTime(clamped);

  // Candidate valid positions: 0, before each clip, after each clip
  const candidates: number[] = [0];
  for (const o of others) {
    if (o.start - duration >= 0) candidates.push(o.start - duration);
    candidates.push(o.end);
  }

  let best = others.length > 0 ? others[others.length - 1].end : 0;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!overlaps(c)) {
      const dist = Math.abs(c - clamped);
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
  }
  return roundTime(best);
}

/**
 * Reorders clips on V1 by placing the dragged clip at the target index and packing contiguously
 * (or preserving gaps if not colliding).
 */
export function packClipsWithoutOverlap(clips: Clip[]): Clip[] {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  let cursor = 0;
  return sorted.map((c) => {
    const start = Math.max(cursor, c.start);
    const dur = getClipDuration(c);
    cursor = roundTime(start + dur);
    return { ...c, start: roundTime(start) };
  });
}

export function getNextAppendTime(clips: Clip[]): number {
  let end = 0;
  for (const c of clips) {
    const ce = c.start + getClipDuration(c);
    if (ce > end) end = ce;
  }
  return roundTime(end);
}

export function createClipFromMedia(media: MediaItem, start: number): Clip {
  const out = media.type === 'image' ? 5 : roundTime(media.duration ?? 5);
  return {
    id: uid('c'),
    mediaId: media.id,
    start: roundTime(start),
    in: 0,
    out,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    brightness: 0,
    contrast: 1,
    saturation: 1,
    blur: 0,
    fit: 'contain',
    muted: false,
    transitionIn: null,
  };
}

export function createOverlayFromMedia(media: MediaItem, start: number): OverlayClip {
  const out = media.type === 'image' ? 4 : roundTime(Math.min(media.duration ?? 5, 10));
  return {
    id: uid('ov'),
    mediaId: media.id,
    start: roundTime(start),
    in: 0,
    out,
    x: 0.78,
    y: 0.24,
    scale: 0.32,
    opacity: 1,
    volume: 0,
    fadeIn: 0.2,
    fadeOut: 0.2,
    muted: true,
  };
}

export function createAudioFromMedia(media: MediaItem, start: number, track = 0): AudioClip {
  return {
    id: uid('a'),
    mediaId: media.id,
    start: roundTime(start),
    in: 0,
    out: roundTime(media.duration ?? 5),
    volume: track === 1 ? 0.3 : 1,
    fadeIn: 0,
    fadeOut: 0,
    track,
    speed: 1,
    muted: false,
  };
}

export interface TitlePreset {
  id: string;
  label: string;
  description: string;
  template: Omit<TitleItem, 'id' | 'start' | 'end'>;
}

export const TITLE_PRESETS: TitlePreset[] = [
  {
    id: 'bold-headline',
    label: 'Bold headline',
    description: 'High-impact YouTube title',
    template: {
      text: 'Big moment',
      x: 0.5,
      y: 0.5,
      size: 0.11,
      color: '#ffffff',
      fontFamily: 'sans-serif',
      fontWeight: '900',
      italic: false,
      bgColor: null,
      strokeColor: '#000000',
      strokeWidth: 4,
      shadow: true,
      align: 'center',
      fadeIn: 0.2,
      fadeOut: 0.2,
      stylePreset: 'bold-headline',
    },
  },
  {
    id: 'caption-pill',
    label: 'Caption pill',
    description: 'Clean lower caption on dark pill',
    template: {
      text: 'Subtitle caption here',
      x: 0.5,
      y: 0.84,
      size: 0.055,
      color: '#ffffff',
      fontFamily: 'sans-serif',
      fontWeight: 'bold',
      italic: false,
      bgColor: 'rgba(10, 12, 16, 0.78)',
      strokeColor: null,
      strokeWidth: 0,
      shadow: false,
      align: 'center',
      fadeIn: 0.15,
      fadeOut: 0.15,
      stylePreset: 'caption-pill',
    },
  },
  {
    id: 'lower-third',
    label: 'Lower third',
    description: 'Speaker name & role',
    template: {
      text: 'Alex Rivera\nCreative Director',
      x: 0.22,
      y: 0.82,
      size: 0.048,
      color: '#ffffff',
      fontFamily: 'sans-serif',
      fontWeight: 'bold',
      italic: false,
      bgColor: 'rgba(37, 99, 235, 0.9)',
      strokeColor: null,
      strokeWidth: 0,
      shadow: true,
      align: 'left',
      fadeIn: 0.25,
      fadeOut: 0.25,
      stylePreset: 'lower-third',
    },
  },
  {
    id: 'yellow-pop',
    label: 'Creator pop',
    description: 'Punchy yellow accent caption',
    template: {
      text: 'WAIT FOR THIS',
      x: 0.5,
      y: 0.78,
      size: 0.085,
      color: '#facc15',
      fontFamily: 'sans-serif',
      fontWeight: '900',
      italic: false,
      bgColor: null,
      strokeColor: '#000000',
      strokeWidth: 5,
      shadow: true,
      align: 'center',
      fadeIn: 0.1,
      fadeOut: 0.1,
      stylePreset: 'yellow-pop',
    },
  },
  {
    id: 'cinematic',
    label: 'Cinematic',
    description: 'Minimalist film title',
    template: {
      text: 'Chapter One',
      x: 0.5,
      y: 0.48,
      size: 0.075,
      color: '#f8fafc',
      fontFamily: 'Georgia, serif',
      fontWeight: 'normal',
      italic: false,
      bgColor: null,
      strokeColor: null,
      strokeWidth: 0,
      shadow: true,
      align: 'center',
      fadeIn: 0.6,
      fadeOut: 0.6,
      stylePreset: 'cinematic',
    },
  },
];

export const COLOR_PRESETS = [
  { name: 'Normal', brightness: 0, contrast: 1, saturation: 1, blur: 0 },
  { name: 'Vivid', brightness: 0.04, contrast: 1.15, saturation: 1.45, blur: 0 },
  { name: 'Cinematic', brightness: -0.04, contrast: 1.22, saturation: 0.82, blur: 0 },
  { name: 'Bright', brightness: 0.14, contrast: 1.05, saturation: 1.1, blur: 0 },
  { name: 'B&W', brightness: 0, contrast: 1.2, saturation: 0, blur: 0 },
  { name: 'Dreamy', brightness: 0.06, contrast: 0.92, saturation: 1.15, blur: 2 },
];

export const RESOLUTION_PRESETS = [
  { label: '1080p Full HD (16:9)', width: 1920, height: 1080 },
  { label: '720p HD (16:9)', width: 1280, height: 720 },
  { label: 'Shorts / Reels (9:16)', width: 1080, height: 1920 },
  { label: 'Square (1:1)', width: 1080, height: 1080 },
  { label: '4K UHD (16:9)', width: 3840, height: 2160 },
];
