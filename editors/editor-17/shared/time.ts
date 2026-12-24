import type { AudioClipItem, ClipItem, OverlayClipItem, ProjectData } from './types.ts';

export function getClipSpeed(clip: { speed?: number }): number {
  const s = clip.speed;
  if (typeof s === 'number' && Number.isFinite(s) && s > 0) {
    return s;
  }
  return 1;
}

export function getClipTimelineDuration(clip: { in: number; out: number; speed?: number }): number {
  return Math.max(0, (clip.out - clip.in) / getClipSpeed(clip));
}

export function getClipEnd(clip: { start: number; in: number; out: number; speed?: number }): number {
  return clip.start + getClipTimelineDuration(clip);
}

export function getProjectDuration(project: ProjectData): number {
  let maxEnd = 0;
  for (const clip of project.clips) {
    const end = getClipEnd(clip);
    if (end > maxEnd) maxEnd = end;
  }
  for (const a of project.audio) {
    const end = getClipEnd(a);
    if (end > maxEnd) maxEnd = end;
  }
  for (const t of project.titles) {
    if (t.end > maxEnd) maxEnd = t.end;
  }
  if (Array.isArray(project.overlays)) {
    for (const o of project.overlays) {
      const end = getClipEnd(o);
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd;
}

export function formatTimecode(seconds: number, fps = 30, showFrames = true): string {
  const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.round(clamped * fps);
  const framesPerHour = Math.round(fps * 3600);
  const framesPerMin = Math.round(fps * 60);
  const roundedFps = Math.max(1, Math.round(fps));

  if (!showFrames) {
    const totalSec = Math.floor(clamped);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const ms = Math.floor((clamped - totalSec) * 100);
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
  }

  const hrs = Math.floor(totalFrames / framesPerHour);
  const remAfterHrs = totalFrames % framesPerHour;
  const mins = Math.floor(remAfterHrs / framesPerMin);
  const remAfterMins = remAfterHrs % framesPerMin;
  const secs = Math.floor(remAfterMins / roundedFps);
  const frames = remAfterMins % roundedFps;

  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

export function formatShortDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'Image';
  const s = Math.max(0, seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatChapterTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function roundTime(t: number): number {
  return Math.round(t * 10000) / 10000;
}

export function computeFadeGain(
  localTime: number,
  duration: number,
  fadeIn: number,
  fadeOut: number
): number {
  if (duration <= 0) return 0;
  let factor = 1;
  const effIn = Math.min(Math.max(0, fadeIn), duration);
  const effOut = Math.min(Math.max(0, fadeOut), duration);
  if (effIn > 0 && localTime < effIn) {
    factor *= Math.max(0, Math.min(1, localTime / effIn));
  }
  if (effOut > 0 && localTime > duration - effOut) {
    factor *= Math.max(0, Math.min(1, (duration - localTime) / effOut));
  }
  return factor;
}

export function collectProjectMediaIds(project: ProjectData): string[] {
  const ids = new Set<string>();
  for (const clip of project.clips) {
    if (clip.mediaId) ids.add(clip.mediaId);
  }
  for (const a of project.audio) {
    if (a.mediaId) ids.add(a.mediaId);
  }
  if (Array.isArray(project.overlays)) {
    for (const o of project.overlays) {
      if (o.mediaId) ids.add(o.mediaId);
    }
  }
  return Array.from(ids);
}

export type AnyTimedMediaClip = ClipItem | AudioClipItem | OverlayClipItem;
