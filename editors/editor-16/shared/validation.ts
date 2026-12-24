import { findClipOverlap, getClipSpeed } from './timelineMath.js';
import type { AudioClip, Clip, MediaItem, OverlayClip, ProjectData, TitleItem } from './types.js';

const DURATION_EPS = 0.02;

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateProjectData(
  data: unknown,
  mediaMap: Map<string, MediaItem>
): { ok: true; value: ProjectData } | { ok: false; error: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Project body must be a JSON object' };
  }

  const raw = data as Record<string, unknown>;

  if (typeof raw.name !== 'string') {
    return { ok: false, error: 'Project name must be a string' };
  }
  if (!isFiniteNum(raw.width) || !Number.isInteger(raw.width) || raw.width < 2 || raw.width > 7680) {
    return { ok: false, error: 'Project width must be an integer between 2 and 7680' };
  }
  if (!isFiniteNum(raw.height) || !Number.isInteger(raw.height) || raw.height < 2 || raw.height > 7680) {
    return { ok: false, error: 'Project height must be an integer between 2 and 7680' };
  }
  if (!isFiniteNum(raw.fps) || raw.fps <= 0 || raw.fps > 120) {
    return { ok: false, error: 'Project fps must be a number between 0 and 120' };
  }
  if (!Array.isArray(raw.clips)) {
    return { ok: false, error: 'Project clips must be an array' };
  }
  if (!Array.isArray(raw.audio)) {
    return { ok: false, error: 'Project audio must be an array' };
  }
  if (!Array.isArray(raw.titles)) {
    return { ok: false, error: 'Project titles must be an array' };
  }

  // Validate clips
  const clipIds = new Set<string>();
  const validatedClips: Clip[] = [];
  for (let i = 0; i < raw.clips.length; i++) {
    const c = raw.clips[i] as Record<string, unknown>;
    if (!c || typeof c !== 'object') {
      return { ok: false, error: `Clip at index ${i} must be an object` };
    }
    if (typeof c.id !== 'string' || c.id.length === 0) {
      return { ok: false, error: `Clip at index ${i} must have a non-empty id` };
    }
    if (clipIds.has(c.id)) {
      return { ok: false, error: `Duplicate clip id "${c.id}"` };
    }
    clipIds.add(c.id);

    if (typeof c.mediaId !== 'string') {
      return { ok: false, error: `Clip "${c.id}" must have a mediaId` };
    }
    const media = mediaMap.get(c.mediaId);
    if (!media) {
      return { ok: false, error: `Clip "${c.id}" references missing media "${c.mediaId}"` };
    }
    if (media.type !== 'video' && media.type !== 'image') {
      return { ok: false, error: `Clip "${c.id}" uses audio media "${c.mediaId}" on the video track` };
    }

    if (!isFiniteNum(c.start) || c.start < 0) {
      return { ok: false, error: `Clip "${c.id}" has invalid start time` };
    }
    if (!isFiniteNum(c.in) || c.in < 0) {
      return { ok: false, error: `Clip "${c.id}" has invalid in time` };
    }
    if (!isFiniteNum(c.out) || c.out <= c.in) {
      return { ok: false, error: `Clip "${c.id}" must have out > in` };
    }
    if (media.type === 'image') {
      if (Math.abs(c.in) > 1e-6) {
        return { ok: false, error: `Image clip "${c.id}" must have in = 0` };
      }
    } else if (media.duration !== null && c.out > media.duration + DURATION_EPS) {
      return {
        ok: false,
        error: `Clip "${c.id}" out (${c.out}) exceeds media duration (${media.duration})`,
      };
    }

    if (!isFiniteNum(c.volume) || c.volume < 0 || c.volume > 2) {
      return { ok: false, error: `Clip "${c.id}" volume must be between 0 and 2` };
    }
    if (!isFiniteNum(c.fadeIn) || c.fadeIn < 0) {
      return { ok: false, error: `Clip "${c.id}" fadeIn must be >= 0` };
    }
    if (!isFiniteNum(c.fadeOut) || c.fadeOut < 0) {
      return { ok: false, error: `Clip "${c.id}" fadeOut must be >= 0` };
    }
    if (c.speed !== undefined && (!isFiniteNum(c.speed) || c.speed < 0.25 || c.speed > 4)) {
      return { ok: false, error: `Clip "${c.id}" speed must be between 0.25 and 4` };
    }

    validatedClips.push(c as unknown as Clip);
  }

  const overlap = findClipOverlap(validatedClips);
  if (overlap) {
    return {
      ok: false,
      error: `Clips "${overlap[0].id}" and "${overlap[1].id}" overlap on the main video track`,
    };
  }

  // Validate audio items
  const audioIds = new Set<string>();
  const validatedAudio: AudioClip[] = [];
  for (let i = 0; i < raw.audio.length; i++) {
    const a = raw.audio[i] as Record<string, unknown>;
    if (!a || typeof a !== 'object') {
      return { ok: false, error: `Audio item at index ${i} must be an object` };
    }
    if (typeof a.id !== 'string' || a.id.length === 0) {
      return { ok: false, error: `Audio item at index ${i} must have a non-empty id` };
    }
    if (audioIds.has(a.id)) {
      return { ok: false, error: `Duplicate audio id "${a.id}"` };
    }
    audioIds.add(a.id);

    if (typeof a.mediaId !== 'string') {
      return { ok: false, error: `Audio "${a.id}" must have a mediaId` };
    }
    const media = mediaMap.get(a.mediaId);
    if (!media) {
      return { ok: false, error: `Audio "${a.id}" references missing media "${a.mediaId}"` };
    }
    if (!media.hasAudio || media.type === 'image') {
      return { ok: false, error: `Audio "${a.id}" references media "${a.mediaId}" which has no audio` };
    }
    if (!isFiniteNum(a.start) || a.start < 0) {
      return { ok: false, error: `Audio "${a.id}" has invalid start time` };
    }
    if (!isFiniteNum(a.in) || a.in < 0) {
      return { ok: false, error: `Audio "${a.id}" has invalid in time` };
    }
    if (!isFiniteNum(a.out) || a.out <= a.in) {
      return { ok: false, error: `Audio "${a.id}" must have out > in` };
    }
    if (media.duration !== null && a.out > media.duration + DURATION_EPS) {
      return {
        ok: false,
        error: `Audio "${a.id}" out (${a.out}) exceeds media duration (${media.duration})`,
      };
    }
    if (!isFiniteNum(a.volume) || a.volume < 0 || a.volume > 2) {
      return { ok: false, error: `Audio "${a.id}" volume must be between 0 and 2` };
    }
    if (!isFiniteNum(a.fadeIn) || a.fadeIn < 0) {
      return { ok: false, error: `Audio "${a.id}" fadeIn must be >= 0` };
    }
    if (!isFiniteNum(a.fadeOut) || a.fadeOut < 0) {
      return { ok: false, error: `Audio "${a.id}" fadeOut must be >= 0` };
    }
    if (a.speed !== undefined && (!isFiniteNum(a.speed) || a.speed < 0.25 || a.speed > 4)) {
      return { ok: false, error: `Audio "${a.id}" speed must be between 0.25 and 4` };
    }
    validatedAudio.push(a as unknown as AudioClip);
  }

  // Validate titles
  const titleIds = new Set<string>();
  const validatedTitles: TitleItem[] = [];
  for (let i = 0; i < raw.titles.length; i++) {
    const t = raw.titles[i] as Record<string, unknown>;
    if (!t || typeof t !== 'object') {
      return { ok: false, error: `Title at index ${i} must be an object` };
    }
    if (typeof t.id !== 'string' || t.id.length === 0) {
      return { ok: false, error: `Title at index ${i} must have a non-empty id` };
    }
    if (titleIds.has(t.id)) {
      return { ok: false, error: `Duplicate title id "${t.id}"` };
    }
    titleIds.add(t.id);

    if (typeof t.text !== 'string') {
      return { ok: false, error: `Title "${t.id}" text must be a string` };
    }
    if (!isFiniteNum(t.start) || t.start < 0) {
      return { ok: false, error: `Title "${t.id}" has invalid start time` };
    }
    if (!isFiniteNum(t.end) || t.end <= t.start) {
      return { ok: false, error: `Title "${t.id}" must have end > start` };
    }
    if (!isFiniteNum(t.x) || !isFiniteNum(t.y)) {
      return { ok: false, error: `Title "${t.id}" x and y must be finite numbers` };
    }
    if (!isFiniteNum(t.size) || t.size <= 0 || t.size > 2) {
      return { ok: false, error: `Title "${t.id}" size must be > 0 and <= 2` };
    }
    if (typeof t.color !== 'string' || t.color.trim().length === 0) {
      return { ok: false, error: `Title "${t.id}" color must be a non-empty string` };
    }
    validatedTitles.push(t as unknown as TitleItem);
  }

  // Validate optional overlays
  let validatedOverlays: OverlayClip[] | undefined;
  if (raw.overlays !== undefined) {
    if (!Array.isArray(raw.overlays)) {
      return { ok: false, error: 'Project overlays must be an array' };
    }
    const overlayIds = new Set<string>();
    validatedOverlays = [];
    for (let i = 0; i < raw.overlays.length; i++) {
      const o = raw.overlays[i] as Record<string, unknown>;
      if (!o || typeof o !== 'object') {
        return { ok: false, error: `Overlay at index ${i} must be an object` };
      }
      if (typeof o.id !== 'string' || o.id.length === 0) {
        return { ok: false, error: `Overlay at index ${i} must have a non-empty id` };
      }
      if (overlayIds.has(o.id)) {
        return { ok: false, error: `Duplicate overlay id "${o.id}"` };
      }
      overlayIds.add(o.id);

      if (typeof o.mediaId !== 'string') {
        return { ok: false, error: `Overlay "${o.id}" must have a mediaId` };
      }
      const media = mediaMap.get(o.mediaId);
      if (!media) {
        return { ok: false, error: `Overlay "${o.id}" references missing media "${o.mediaId}"` };
      }
      if (media.type !== 'video' && media.type !== 'image') {
        return { ok: false, error: `Overlay "${o.id}" must reference video or image media` };
      }
      if (!isFiniteNum(o.start) || o.start < 0) {
        return { ok: false, error: `Overlay "${o.id}" has invalid start time` };
      }
      if (!isFiniteNum(o.in) || o.in < 0) {
        return { ok: false, error: `Overlay "${o.id}" has invalid in time` };
      }
      if (!isFiniteNum(o.out) || o.out <= o.in) {
        return { ok: false, error: `Overlay "${o.id}" must have out > in` };
      }
      if (media.type === 'image' && Math.abs(o.in) > 1e-6) {
        return { ok: false, error: `Image overlay "${o.id}" must have in = 0` };
      }
      if (media.type === 'video' && media.duration !== null && o.out > media.duration + DURATION_EPS) {
        return { ok: false, error: `Overlay "${o.id}" out exceeds media duration` };
      }
      if (!isFiniteNum(o.x) || !isFiniteNum(o.y) || !isFiniteNum(o.width) || !isFiniteNum(o.height)) {
        return { ok: false, error: `Overlay "${o.id}" x, y, width, height must be finite numbers` };
      }
      if (o.width <= 0 || o.height <= 0) {
        return { ok: false, error: `Overlay "${o.id}" width and height must be > 0` };
      }
      if (o.volume !== undefined && (!isFiniteNum(o.volume) || o.volume < 0 || o.volume > 2)) {
        return { ok: false, error: `Overlay "${o.id}" volume must be between 0 and 2` };
      }
      validatedOverlays.push(o as unknown as OverlayClip);
    }
  }

  // Preserve any extra fields cleanly while normalizing base fields
  const result: ProjectData = {
    ...(raw as unknown as ProjectData),
    name: raw.name,
    width: raw.width,
    height: raw.height,
    fps: raw.fps,
    clips: validatedClips,
    audio: validatedAudio,
    titles: validatedTitles,
  };
  if (validatedOverlays !== undefined) {
    result.overlays = validatedOverlays;
  }

  // Ensure speed getter doesn't produce zero-duration clips
  for (const c of result.clips) {
    if ((c.out - c.in) / getClipSpeed(c) <= 0) {
      return { ok: false, error: `Clip "${c.id}" has zero duration` };
    }
  }

  return { ok: true, value: result };
}

export function extractReferencedMediaIds(project: ProjectData): Set<string> {
  const ids = new Set<string>();
  for (const c of project.clips) ids.add(c.mediaId);
  for (const a of project.audio) ids.add(a.mediaId);
  if (project.overlays) {
    for (const o of project.overlays) ids.add(o.mediaId);
  }
  return ids;
}
