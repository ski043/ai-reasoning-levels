import { getClipEnd, getClipSpeed } from './time.ts';
import type {
  AudioClipItem,
  ClipItem,
  MediaItem,
  OverlayClipItem,
  ProjectData,
  TitleItem,
  TransitionType,
} from './types.ts';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

const DURATION_EPSILON = 0.005; // 5ms tolerance for floating point media durations
const OVERLAP_EPSILON = 1e-6; // 1 microsecond tolerance for adjacent IEEE754 clip ends

const VALID_TRANSITIONS = new Set<TransitionType>([
  'crossfade',
  'fadeblack',
  'wipeleft',
  'wiperight',
  'wipeup',
  'wipedown',
  'slideleft',
  'slideright',
]);

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function validateSpeed(speed: unknown, label: string): string | null {
  if (speed === undefined) return null;
  if (!isFiniteNum(speed) || speed < 0.25 || speed > 4) {
    return `${label}: speed must be between 0.25 and 4`;
  }
  return null;
}

function validateTransform(transform: unknown, label: string): string | null {
  if (transform === undefined || transform === null) return null;
  if (typeof transform !== 'object' || Array.isArray(transform)) {
    return `${label}: transform must be an object`;
  }
  const t = transform as Record<string, unknown>;
  if (t.fit !== undefined && t.fit !== 'contain' && t.fit !== 'cover' && t.fit !== 'fill') {
    return `${label}: transform.fit must be contain, cover, or fill`;
  }
  if (t.scale !== undefined && (!isFiniteNum(t.scale) || t.scale <= 0 || t.scale > 10)) {
    return `${label}: transform.scale must be between 0 and 10`;
  }
  if (t.x !== undefined && !isFiniteNum(t.x)) {
    return `${label}: transform.x must be a finite number`;
  }
  if (t.y !== undefined && !isFiniteNum(t.y)) {
    return `${label}: transform.y must be a finite number`;
  }
  if (t.rotation !== undefined && !isFiniteNum(t.rotation)) {
    return `${label}: transform.rotation must be a finite number`;
  }
  if (t.opacity !== undefined && (!isFiniteNum(t.opacity) || t.opacity < 0 || t.opacity > 1)) {
    return `${label}: transform.opacity must be between 0 and 1`;
  }
  return null;
}

function validateClipCommon(
  clip: Record<string, unknown>,
  media: MediaItem | undefined,
  label: string,
  allowedTypes: Array<'video' | 'audio' | 'image'>,
  requireAudio: boolean
): string | null {
  if (!isNonEmptyString(clip.id)) {
    return `${label}: id must be a non-empty string`;
  }
  if (!isNonEmptyString(clip.mediaId)) {
    return `${label}: mediaId must be a non-empty string`;
  }
  if (!media) {
    return `${label}: referenced media "${clip.mediaId}" does not exist`;
  }
  if (!allowedTypes.includes(media.type)) {
    return `${label}: media "${clip.mediaId}" has type "${media.type}", expected ${allowedTypes.join(' or ')}`;
  }
  if (requireAudio && !media.hasAudio) {
    return `${label}: media "${clip.mediaId}" has no audio track`;
  }
  if (!isFiniteNum(clip.start) || clip.start < 0) {
    return `${label}: start must be a non-negative number`;
  }
  if (!isFiniteNum(clip.in) || clip.in < 0) {
    return `${label}: in must be a non-negative number`;
  }
  if (!isFiniteNum(clip.out) || clip.out <= clip.in) {
    return `${label}: out must be greater than in`;
  }
  if (media.type === 'image') {
    if (Math.abs(clip.in) > 1e-6) {
      return `${label}: in must be 0 for image media`;
    }
  } else {
    const dur = media.duration ?? 0;
    if (clip.in >= dur + DURATION_EPSILON) {
      return `${label}: in (${clip.in}) is outside media duration (${dur})`;
    }
    if (clip.out > dur + DURATION_EPSILON) {
      return `${label}: out (${clip.out}) exceeds media duration (${dur})`;
    }
  }
  if (!isFiniteNum(clip.volume) || clip.volume < 0 || clip.volume > 2) {
    return `${label}: volume must be between 0 and 2`;
  }
  if (!isFiniteNum(clip.fadeIn) || clip.fadeIn < 0) {
    return `${label}: fadeIn must be a non-negative number`;
  }
  if (!isFiniteNum(clip.fadeOut) || clip.fadeOut < 0) {
    return `${label}: fadeOut must be a non-negative number`;
  }
  const speedErr = validateSpeed(clip.speed, label);
  if (speedErr) return speedErr;
  return null;
}

export function validateProjectPayload(
  raw: unknown,
  mediaMap: Map<string, MediaItem>,
  options: { requireVersion?: boolean } = {}
): ValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Project body must be a JSON object' };
  }
  const p = raw as Record<string, unknown>;

  if (options.requireVersion) {
    if (typeof p.version !== 'number' || !Number.isInteger(p.version) || p.version < 1) {
      return { valid: false, error: 'Project version must be a positive integer' };
    }
  }

  if (typeof p.name !== 'string' || p.name.trim().length === 0) {
    return { valid: false, error: 'Project name must be a non-empty string' };
  }
  if (!isFiniteNum(p.width) || !Number.isInteger(p.width) || p.width < 16 || p.width > 8192) {
    return { valid: false, error: 'Project width must be an integer between 16 and 8192' };
  }
  if (!isFiniteNum(p.height) || !Number.isInteger(p.height) || p.height < 16 || p.height > 8192) {
    return { valid: false, error: 'Project height must be an integer between 16 and 8192' };
  }
  if (!isFiniteNum(p.fps) || p.fps < 1 || p.fps > 240) {
    return { valid: false, error: 'Project fps must be a number between 1 and 240' };
  }
  if (!Array.isArray(p.clips)) {
    return { valid: false, error: 'Project clips must be an array' };
  }
  if (!Array.isArray(p.audio)) {
    return { valid: false, error: 'Project audio must be an array' };
  }
  if (!Array.isArray(p.titles)) {
    return { valid: false, error: 'Project titles must be an array' };
  }

  // Validate main clips (V1) and check non-overlap
  const seenClipIds = new Set<string>();
  const validatedClips: ClipItem[] = [];
  for (let i = 0; i < p.clips.length; i++) {
    const rawClip = p.clips[i];
    if (!rawClip || typeof rawClip !== 'object' || Array.isArray(rawClip)) {
      return { valid: false, error: `clips[${i}] must be an object` };
    }
    const c = rawClip as Record<string, unknown>;
    const media = typeof c.mediaId === 'string' ? mediaMap.get(c.mediaId) : undefined;
    const err = validateClipCommon(c, media, `clips[${i}]`, ['video', 'image'], false);
    if (err) return { valid: false, error: err };

    const id = c.id as string;
    if (seenClipIds.has(id)) {
      return { valid: false, error: `Duplicate clip id "${id}"` };
    }
    seenClipIds.add(id);

    const tErr = validateTransform(c.transform, `clips[${i}]`);
    if (tErr) return { valid: false, error: tErr };

    if (c.transitionIn !== undefined && c.transitionIn !== null) {
      if (typeof c.transitionIn !== 'object' || Array.isArray(c.transitionIn)) {
        return { valid: false, error: `clips[${i}].transitionIn must be an object` };
      }
      const tr = c.transitionIn as Record<string, unknown>;
      if (typeof tr.type !== 'string' || !VALID_TRANSITIONS.has(tr.type as TransitionType)) {
        return { valid: false, error: `clips[${i}].transitionIn.type is invalid` };
      }
      if (!isFiniteNum(tr.duration) || tr.duration <= 0 || tr.duration > 10) {
        return { valid: false, error: `clips[${i}].transitionIn.duration must be > 0 and <= 10` };
      }
    }

    validatedClips.push(c as unknown as ClipItem);
  }

  // Ensure V1 clips do not overlap
  const sortedClips = [...validatedClips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sortedClips.length; i++) {
    const prev = sortedClips[i - 1];
    const curr = sortedClips[i];
    const prevEnd = getClipEnd(prev);
    if (prevEnd > curr.start + OVERLAP_EPSILON) {
      return {
        valid: false,
        error: `Video clips "${prev.id}" (ends at ${prevEnd.toFixed(3)}s) and "${curr.id}" (starts at ${curr.start.toFixed(3)}s) overlap`,
      };
    }
  }

  // Validate audio clips (may overlap)
  const seenAudioIds = new Set<string>();
  for (let i = 0; i < p.audio.length; i++) {
    const rawAudio = p.audio[i];
    if (!rawAudio || typeof rawAudio !== 'object' || Array.isArray(rawAudio)) {
      return { valid: false, error: `audio[${i}] must be an object` };
    }
    const a = rawAudio as Record<string, unknown>;
    const media = typeof a.mediaId === 'string' ? mediaMap.get(a.mediaId) : undefined;
    const err = validateClipCommon(a, media, `audio[${i}]`, ['audio', 'video'], true);
    if (err) return { valid: false, error: err };

    const id = a.id as string;
    if (seenAudioIds.has(id)) {
      return { valid: false, error: `Duplicate audio id "${id}"` };
    }
    seenAudioIds.add(id);

    if (a.pan !== undefined && (!isFiniteNum(a.pan) || a.pan < -1 || a.pan > 1)) {
      return { valid: false, error: `audio[${i}].pan must be between -1 and 1` };
    }
    void (a as unknown as AudioClipItem);
  }

  // Validate titles
  const seenTitleIds = new Set<string>();
  for (let i = 0; i < p.titles.length; i++) {
    const rawTitle = p.titles[i];
    if (!rawTitle || typeof rawTitle !== 'object' || Array.isArray(rawTitle)) {
      return { valid: false, error: `titles[${i}] must be an object` };
    }
    const t = rawTitle as Record<string, unknown>;
    if (!isNonEmptyString(t.id)) {
      return { valid: false, error: `titles[${i}].id must be a non-empty string` };
    }
    if (seenTitleIds.has(t.id)) {
      return { valid: false, error: `Duplicate title id "${t.id}"` };
    }
    seenTitleIds.add(t.id);
    if (typeof t.text !== 'string') {
      return { valid: false, error: `titles[${i}].text must be a string` };
    }
    if (!isFiniteNum(t.start) || t.start < 0) {
      return { valid: false, error: `titles[${i}].start must be a non-negative number` };
    }
    if (!isFiniteNum(t.end) || t.end <= t.start) {
      return { valid: false, error: `titles[${i}].end must be greater than start` };
    }
    if (!isFiniteNum(t.x) || !isFiniteNum(t.y)) {
      return { valid: false, error: `titles[${i}].x and y must be finite numbers` };
    }
    if (!isFiniteNum(t.size) || t.size <= 0 || t.size > 2) {
      return { valid: false, error: `titles[${i}].size must be > 0 and <= 2` };
    }
    if (!isNonEmptyString(t.color)) {
      return { valid: false, error: `titles[${i}].color must be a non-empty string` };
    }
    if (t.fadeIn !== undefined && (!isFiniteNum(t.fadeIn) || t.fadeIn < 0)) {
      return { valid: false, error: `titles[${i}].fadeIn must be >= 0` };
    }
    if (t.fadeOut !== undefined && (!isFiniteNum(t.fadeOut) || t.fadeOut < 0)) {
      return { valid: false, error: `titles[${i}].fadeOut must be >= 0` };
    }
    if (t.opacity !== undefined && (!isFiniteNum(t.opacity) || t.opacity < 0 || t.opacity > 1)) {
      return { valid: false, error: `titles[${i}].opacity must be between 0 and 1` };
    }
    void (t as unknown as TitleItem);
  }

  // Validate optional overlays (V2+ PIP / B-roll)
  if (p.overlays !== undefined) {
    if (!Array.isArray(p.overlays)) {
      return { valid: false, error: 'Project overlays must be an array' };
    }
    const seenOverlayIds = new Set<string>();
    for (let i = 0; i < p.overlays.length; i++) {
      const rawOv = p.overlays[i];
      if (!rawOv || typeof rawOv !== 'object' || Array.isArray(rawOv)) {
        return { valid: false, error: `overlays[${i}] must be an object` };
      }
      const o = rawOv as Record<string, unknown>;
      const media = typeof o.mediaId === 'string' ? mediaMap.get(o.mediaId) : undefined;
      const err = validateClipCommon(o, media, `overlays[${i}]`, ['video', 'image'], false);
      if (err) return { valid: false, error: err };
      const id = o.id as string;
      if (seenOverlayIds.has(id)) {
        return { valid: false, error: `Duplicate overlay id "${id}"` };
      }
      seenOverlayIds.add(id);
      const tErr = validateTransform(o.transform, `overlays[${i}]`);
      if (tErr) return { valid: false, error: tErr };
      void (o as unknown as OverlayClipItem);
    }
  }

  // Validate optional markers
  if (p.markers !== undefined) {
    if (!Array.isArray(p.markers)) {
      return { valid: false, error: 'Project markers must be an array' };
    }
    for (let i = 0; i < p.markers.length; i++) {
      const m = p.markers[i] as Record<string, unknown>;
      if (!m || typeof m !== 'object' || !isNonEmptyString(m.id) || !isFiniteNum(m.time) || m.time < 0) {
        return { valid: false, error: `markers[${i}] is invalid` };
      }
    }
  }

  // Verify speed doesn't create zero duration
  for (const c of validatedClips) {
    if ((c.out - c.in) / getClipSpeed(c) <= 0) {
      return { valid: false, error: `Clip "${c.id}" has zero duration` };
    }
  }

  void (p as unknown as ProjectData);
  return { valid: true };
}
