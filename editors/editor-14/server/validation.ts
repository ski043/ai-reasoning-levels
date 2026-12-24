import { getMediaById } from './db.js';
import type { AudioItem, ClipItem, ProjectBase, TitleItem } from '../shared/types.js';

const DURATION_EPSILON = 0.05;
const OVERLAP_EPSILON = 0.0005;

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateProjectBody(
  body: unknown,
  requireVersion: boolean
): { ok: true; base: ProjectBase; version?: number } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Project body must be a JSON object.' };
  }

  const obj = body as Record<string, unknown>;

  let version: number | undefined;
  if (requireVersion) {
    if (!isFiniteNum(obj.version) || !Number.isInteger(obj.version) || obj.version < 1) {
      return { ok: false, error: 'Project version must be a positive integer.' };
    }
    version = obj.version;
  }

  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { ok: false, error: 'Project name must be a non-empty string.' };
  }
  if (!isFiniteNum(obj.width) || !Number.isInteger(obj.width) || obj.width < 16 || obj.width > 7680) {
    return { ok: false, error: 'Project width must be an integer between 16 and 7680.' };
  }
  if (!isFiniteNum(obj.height) || !Number.isInteger(obj.height) || obj.height < 16 || obj.height > 4320) {
    return { ok: false, error: 'Project height must be an integer between 16 and 4320.' };
  }
  if (!isFiniteNum(obj.fps) || obj.fps < 1 || obj.fps > 120) {
    return { ok: false, error: 'Project fps must be a number between 1 and 120.' };
  }
  if (!Array.isArray(obj.clips)) {
    return { ok: false, error: 'Project clips must be an array.' };
  }
  if (!Array.isArray(obj.audio)) {
    return { ok: false, error: 'Project audio must be an array.' };
  }
  if (!Array.isArray(obj.titles)) {
    return { ok: false, error: 'Project titles must be an array.' };
  }

  // Validate clips
  const clips: ClipItem[] = [];
  for (let i = 0; i < obj.clips.length; i++) {
    const raw = obj.clips[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `Clip at index ${i} must be an object.` };
    }
    const c = raw as Record<string, unknown>;
    if (typeof c.id !== 'string' || !c.id) return { ok: false, error: `Clip at index ${i} is missing id.` };
    if (typeof c.mediaId !== 'string' || !c.mediaId) {
      return { ok: false, error: `Clip "${c.id}" is missing mediaId.` };
    }
    const media = getMediaById(c.mediaId);
    if (!media) {
      return { ok: false, error: `Clip "${c.id}" references non-existent media "${c.mediaId}".` };
    }
    if (media.type !== 'video' && media.type !== 'image') {
      return { ok: false, error: `Clip "${c.id}" references media "${c.mediaId}" of type "${media.type}", expected video or image.` };
    }
    if (!isFiniteNum(c.start) || c.start < 0) {
      return { ok: false, error: `Clip "${c.id}" has invalid start time.` };
    }
    if (!isFiniteNum(c.in) || c.in < 0) {
      return { ok: false, error: `Clip "${c.id}" has invalid in time.` };
    }
    if (!isFiniteNum(c.out) || c.out <= c.in) {
      return { ok: false, error: `Clip "${c.id}" must have out > in.` };
    }
    if (media.type === 'video' && media.duration !== null && c.out > media.duration + DURATION_EPSILON) {
      return {
        ok: false,
        error: `Clip "${c.id}" out (${c.out}) exceeds media duration (${media.duration}).`,
      };
    }
    if (media.type === 'image' && c.in !== 0) {
      return { ok: false, error: `Image clip "${c.id}" must have in = 0.` };
    }
    if (!isFiniteNum(c.volume) || c.volume < 0 || c.volume > 2) {
      return { ok: false, error: `Clip "${c.id}" volume must be between 0 and 2.` };
    }
    if (!isFiniteNum(c.fadeIn) || c.fadeIn < 0) {
      return { ok: false, error: `Clip "${c.id}" fadeIn must be >= 0.` };
    }
    if (!isFiniteNum(c.fadeOut) || c.fadeOut < 0) {
      return { ok: false, error: `Clip "${c.id}" fadeOut must be >= 0.` };
    }
    clips.push(c as unknown as ClipItem);
  }

  // Check clips do not overlap
  const sortedClips = [...clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sortedClips.length; i++) {
    const prev = sortedClips[i - 1];
    const curr = sortedClips[i];
    const prevEnd = prev.start + (prev.out - prev.in);
    if (curr.start < prevEnd - OVERLAP_EPSILON) {
      return {
        ok: false,
        error: `Clips "${prev.id}" and "${curr.id}" overlap on the timeline.`,
      };
    }
  }

  // Validate audio
  const audio: AudioItem[] = [];
  for (let i = 0; i < obj.audio.length; i++) {
    const raw = obj.audio[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `Audio item at index ${i} must be an object.` };
    }
    const a = raw as Record<string, unknown>;
    if (typeof a.id !== 'string' || !a.id) return { ok: false, error: `Audio item at index ${i} is missing id.` };
    if (typeof a.mediaId !== 'string' || !a.mediaId) {
      return { ok: false, error: `Audio item "${a.id}" is missing mediaId.` };
    }
    const media = getMediaById(a.mediaId);
    if (!media) {
      return { ok: false, error: `Audio item "${a.id}" references non-existent media "${a.mediaId}".` };
    }
    if (media.type !== 'audio' && !(media.type === 'video' && media.hasAudio)) {
      return { ok: false, error: `Audio item "${a.id}" references media "${a.mediaId}" which has no audio.` };
    }
    if (!isFiniteNum(a.start) || a.start < 0) {
      return { ok: false, error: `Audio item "${a.id}" has invalid start time.` };
    }
    if (!isFiniteNum(a.in) || a.in < 0) {
      return { ok: false, error: `Audio item "${a.id}" has invalid in time.` };
    }
    if (!isFiniteNum(a.out) || a.out <= a.in) {
      return { ok: false, error: `Audio item "${a.id}" must have out > in.` };
    }
    if (media.duration !== null && a.out > media.duration + DURATION_EPSILON) {
      return {
        ok: false,
        error: `Audio item "${a.id}" out (${a.out}) exceeds media duration (${media.duration}).`,
      };
    }
    if (!isFiniteNum(a.volume) || a.volume < 0 || a.volume > 2) {
      return { ok: false, error: `Audio item "${a.id}" volume must be between 0 and 2.` };
    }
    if (!isFiniteNum(a.fadeIn) || a.fadeIn < 0) {
      return { ok: false, error: `Audio item "${a.id}" fadeIn must be >= 0.` };
    }
    if (!isFiniteNum(a.fadeOut) || a.fadeOut < 0) {
      return { ok: false, error: `Audio item "${a.id}" fadeOut must be >= 0.` };
    }
    audio.push(a as unknown as AudioItem);
  }

  // Validate titles
  const titles: TitleItem[] = [];
  for (let i = 0; i < obj.titles.length; i++) {
    const raw = obj.titles[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `Title at index ${i} must be an object.` };
    }
    const t = raw as Record<string, unknown>;
    if (typeof t.id !== 'string' || !t.id) return { ok: false, error: `Title at index ${i} is missing id.` };
    if (typeof t.text !== 'string') return { ok: false, error: `Title "${t.id}" text must be a string.` };
    if (!isFiniteNum(t.start) || t.start < 0) {
      return { ok: false, error: `Title "${t.id}" has invalid start time.` };
    }
    if (!isFiniteNum(t.end) || t.end <= t.start) {
      return { ok: false, error: `Title "${t.id}" must have end > start.` };
    }
    if (!isFiniteNum(t.x) || !isFiniteNum(t.y)) {
      return { ok: false, error: `Title "${t.id}" x and y must be numbers.` };
    }
    if (!isFiniteNum(t.size) || t.size <= 0 || t.size > 2) {
      return { ok: false, error: `Title "${t.id}" size must be > 0 and <= 2.` };
    }
    if (typeof t.color !== 'string' || !t.color) {
      return { ok: false, error: `Title "${t.id}" color must be a non-empty string.` };
    }
    titles.push(t as unknown as TitleItem);
  }

  // Preserve any extra top-level fields while stripping id and version
  const { id: _id, version: _ver, ...rest } = obj;
  const base: ProjectBase = {
    ...rest,
    name: obj.name,
    width: obj.width,
    height: obj.height,
    fps: obj.fps,
    clips,
    audio,
    titles,
  };

  return { ok: true, base, version };
}
