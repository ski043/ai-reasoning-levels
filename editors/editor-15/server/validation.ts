import { getMediaById } from './db.js';
import type { AudioClip, Clip, MediaRow, OverlayClip, ProjectData, TitleItem } from './types.js';

const EPS = 1e-3;
const OVERLAP_EPS = 1e-4;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateProjectPayload(
  raw: unknown,
  requireVersion: boolean
): { ok: true; data: ProjectData; version?: number } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Project body must be a JSON object' };
  }

  const obj = raw as Record<string, unknown>;

  let version: number | undefined;
  if (requireVersion) {
    if (!isFiniteNumber(obj.version) || !Number.isInteger(obj.version) || obj.version < 1) {
      return { ok: false, error: 'Project version must be a positive integer' };
    }
    version = obj.version;
  }

  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { ok: false, error: 'Project name must be a non-empty string' };
  }

  if (!isFiniteNumber(obj.width) || !Number.isInteger(obj.width) || obj.width < 16 || obj.width > 7680) {
    return { ok: false, error: 'Project width must be an integer between 16 and 7680' };
  }

  if (!isFiniteNumber(obj.height) || !Number.isInteger(obj.height) || obj.height < 16 || obj.height > 4320) {
    return { ok: false, error: 'Project height must be an integer between 16 and 4320' };
  }

  if (!isFiniteNumber(obj.fps) || obj.fps <= 0 || obj.fps > 240) {
    return { ok: false, error: 'Project fps must be a positive number up to 240' };
  }

  if (!Array.isArray(obj.clips)) {
    return { ok: false, error: 'Project clips must be an array' };
  }

  if (!Array.isArray(obj.audio)) {
    return { ok: false, error: 'Project audio must be an array' };
  }

  if (!Array.isArray(obj.titles)) {
    return { ok: false, error: 'Project titles must be an array' };
  }

  const mediaCache = new Map<string, MediaRow | null>();
  const lookupMedia = (mediaId: string): MediaRow | null => {
    if (!mediaCache.has(mediaId)) {
      mediaCache.set(mediaId, getMediaById(mediaId));
    }
    return mediaCache.get(mediaId) ?? null;
  };

  // Validate clips
  const clipRanges: Array<{ id: string; start: number; end: number }> = [];
  for (let i = 0; i < obj.clips.length; i++) {
    const c = obj.clips[i] as Record<string, unknown>;
    if (!c || typeof c !== 'object') {
      return { ok: false, error: `clips[${i}] must be an object` };
    }
    if (typeof c.id !== 'string' || c.id.length === 0) {
      return { ok: false, error: `clips[${i}].id must be a non-empty string` };
    }
    if (typeof c.mediaId !== 'string' || c.mediaId.length === 0) {
      return { ok: false, error: `clips[${i}].mediaId must be a non-empty string` };
    }
    const media = lookupMedia(c.mediaId);
    if (!media) {
      return { ok: false, error: `clips[${i}] references unknown media '${c.mediaId}'` };
    }
    if (media.type !== 'video' && media.type !== 'image') {
      return { ok: false, error: `clips[${i}] media '${c.mediaId}' must be video or image, not ${media.type}` };
    }

    if (!isFiniteNumber(c.start) || c.start < 0) {
      return { ok: false, error: `clips[${i}].start must be >= 0` };
    }
    if (!isFiniteNumber(c.in) || c.in < 0) {
      return { ok: false, error: `clips[${i}].in must be >= 0` };
    }
    if (!isFiniteNumber(c.out) || c.out <= c.in) {
      return { ok: false, error: `clips[${i}].out must be greater than clips[${i}].in` };
    }

    if (media.type === 'image') {
      if (Math.abs(c.in) > EPS) {
        return { ok: false, error: `clips[${i}].in must be 0 for image media` };
      }
    } else if (media.duration !== null && c.out > media.duration + EPS) {
      return {
        ok: false,
        error: `clips[${i}].out (${c.out}) exceeds media duration (${media.duration})`,
      };
    }

    if (!isFiniteNumber(c.volume) || c.volume < 0 || c.volume > 2) {
      return { ok: false, error: `clips[${i}].volume must be between 0 and 2` };
    }
    if (!isFiniteNumber(c.fadeIn) || c.fadeIn < 0) {
      return { ok: false, error: `clips[${i}].fadeIn must be >= 0` };
    }
    if (!isFiniteNumber(c.fadeOut) || c.fadeOut < 0) {
      return { ok: false, error: `clips[${i}].fadeOut must be >= 0` };
    }

    let speed = 1;
    if (c.speed !== undefined) {
      if (!isFiniteNumber(c.speed) || c.speed < 0.25 || c.speed > 4) {
        return { ok: false, error: `clips[${i}].speed must be between 0.25 and 4` };
      }
      speed = c.speed;
    }

    const duration = (c.out - c.in) / speed;
    clipRanges.push({ id: c.id, start: c.start, end: c.start + duration });
  }

  // Check clips do not overlap
  clipRanges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < clipRanges.length; i++) {
    const prev = clipRanges[i - 1];
    const curr = clipRanges[i];
    if (prev.end > curr.start + OVERLAP_EPS) {
      return {
        ok: false,
        error: `Clips '${prev.id}' and '${curr.id}' overlap on the timeline`,
      };
    }
  }

  // Validate audio clips (may overlap)
  for (let i = 0; i < obj.audio.length; i++) {
    const a = obj.audio[i] as Record<string, unknown>;
    if (!a || typeof a !== 'object') {
      return { ok: false, error: `audio[${i}] must be an object` };
    }
    if (typeof a.id !== 'string' || a.id.length === 0) {
      return { ok: false, error: `audio[${i}].id must be a non-empty string` };
    }
    if (typeof a.mediaId !== 'string' || a.mediaId.length === 0) {
      return { ok: false, error: `audio[${i}].mediaId must be a non-empty string` };
    }
    const media = lookupMedia(a.mediaId);
    if (!media) {
      return { ok: false, error: `audio[${i}] references unknown media '${a.mediaId}'` };
    }
    if (media.type === 'image' || !media.hasAudio) {
      return { ok: false, error: `audio[${i}] media '${a.mediaId}' does not have an audio stream` };
    }

    if (!isFiniteNumber(a.start) || a.start < 0) {
      return { ok: false, error: `audio[${i}].start must be >= 0` };
    }
    if (!isFiniteNumber(a.in) || a.in < 0) {
      return { ok: false, error: `audio[${i}].in must be >= 0` };
    }
    if (!isFiniteNumber(a.out) || a.out <= a.in) {
      return { ok: false, error: `audio[${i}].out must be greater than audio[${i}].in` };
    }
    if (media.duration !== null && a.out > media.duration + EPS) {
      return {
        ok: false,
        error: `audio[${i}].out (${a.out}) exceeds media duration (${media.duration})`,
      };
    }
    if (!isFiniteNumber(a.volume) || a.volume < 0 || a.volume > 2) {
      return { ok: false, error: `audio[${i}].volume must be between 0 and 2` };
    }
    if (!isFiniteNumber(a.fadeIn) || a.fadeIn < 0) {
      return { ok: false, error: `audio[${i}].fadeIn must be >= 0` };
    }
    if (!isFiniteNumber(a.fadeOut) || a.fadeOut < 0) {
      return { ok: false, error: `audio[${i}].fadeOut must be >= 0` };
    }
    if (a.speed !== undefined && (!isFiniteNumber(a.speed) || a.speed < 0.5 || a.speed > 2)) {
      return { ok: false, error: `audio[${i}].speed must be between 0.5 and 2` };
    }
  }

  // Validate titles
  for (let i = 0; i < obj.titles.length; i++) {
    const t = obj.titles[i] as Record<string, unknown>;
    if (!t || typeof t !== 'object') {
      return { ok: false, error: `titles[${i}] must be an object` };
    }
    if (typeof t.id !== 'string' || t.id.length === 0) {
      return { ok: false, error: `titles[${i}].id must be a non-empty string` };
    }
    if (typeof t.text !== 'string') {
      return { ok: false, error: `titles[${i}].text must be a string` };
    }
    if (!isFiniteNumber(t.start) || t.start < 0) {
      return { ok: false, error: `titles[${i}].start must be >= 0` };
    }
    if (!isFiniteNumber(t.end) || t.end <= t.start) {
      return { ok: false, error: `titles[${i}].end must be greater than titles[${i}].start` };
    }
    if (!isFiniteNumber(t.x) || !isFiniteNumber(t.y)) {
      return { ok: false, error: `titles[${i}].x and y must be finite numbers` };
    }
    if (!isFiniteNumber(t.size) || t.size <= 0 || t.size > 2) {
      return { ok: false, error: `titles[${i}].size must be between 0 and 2` };
    }
    if (typeof t.color !== 'string' || t.color.length === 0) {
      return { ok: false, error: `titles[${i}].color must be a string` };
    }
  }

  // Validate optional overlayClips
  if (obj.overlayClips !== undefined) {
    if (!Array.isArray(obj.overlayClips)) {
      return { ok: false, error: 'Project overlayClips must be an array' };
    }
    for (let i = 0; i < obj.overlayClips.length; i++) {
      const o = obj.overlayClips[i] as Record<string, unknown>;
      if (!o || typeof o !== 'object') {
        return { ok: false, error: `overlayClips[${i}] must be an object` };
      }
      if (typeof o.id !== 'string' || !o.id) {
        return { ok: false, error: `overlayClips[${i}].id must be a non-empty string` };
      }
      if (typeof o.mediaId !== 'string' || !o.mediaId) {
        return { ok: false, error: `overlayClips[${i}].mediaId must be a non-empty string` };
      }
      const media = lookupMedia(o.mediaId);
      if (!media) {
        return { ok: false, error: `overlayClips[${i}] references unknown media '${o.mediaId}'` };
      }
      if (media.type !== 'video' && media.type !== 'image') {
        return { ok: false, error: `overlayClips[${i}] media must be video or image` };
      }
      if (!isFiniteNumber(o.start) || o.start < 0) {
        return { ok: false, error: `overlayClips[${i}].start must be >= 0` };
      }
      if (!isFiniteNumber(o.in) || o.in < 0 || !isFiniteNumber(o.out) || o.out <= o.in) {
        return { ok: false, error: `overlayClips[${i}] has invalid in/out` };
      }
      if (media.type === 'video' && media.duration !== null && o.out > media.duration + EPS) {
        return { ok: false, error: `overlayClips[${i}].out exceeds media duration` };
      }
      if (!isFiniteNumber(o.volume) || o.volume < 0 || o.volume > 2) {
        return { ok: false, error: `overlayClips[${i}].volume must be between 0 and 2` };
      }
    }
  }

  const data: ProjectData = {
    ...(obj as unknown as ProjectData),
    name: obj.name,
    width: obj.width,
    height: obj.height,
    fps: obj.fps,
    clips: obj.clips as Clip[],
    audio: obj.audio as AudioClip[],
    titles: obj.titles as TitleItem[],
    ...(obj.overlayClips !== undefined ? { overlayClips: obj.overlayClips as OverlayClip[] } : {}),
  };

  return { ok: true, data, version };
}

export function getProjectDuration(project: ProjectData): number {
  let maxEnd = 0;
  for (const c of project.clips) {
    const speed = c.speed ?? 1;
    const end = c.start + (c.out - c.in) / speed;
    if (end > maxEnd) maxEnd = end;
  }
  for (const a of project.audio) {
    const speed = a.speed ?? 1;
    const end = a.start + (a.out - a.in) / speed;
    if (end > maxEnd) maxEnd = end;
  }
  for (const t of project.titles) {
    if (t.end > maxEnd) maxEnd = t.end;
  }
  if (Array.isArray(project.overlayClips)) {
    for (const o of project.overlayClips) {
      const end = o.start + (o.out - o.in);
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd;
}
