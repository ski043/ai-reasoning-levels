// What an export remembers of its project for good: chapters and captions, in the time of the finished file.
import type { Subtitle } from '@shared/subtitles';
import { spoken } from '@shared/subtitles';
import { frameToTime } from '@shared/timing';
import type { ExportJob, Marker, Project } from '@shared/types';
import type { FrameRange } from './protocol';

/** The chapters of the exported part, also the one it begins in. */
export function chaptersIn(markers: Marker[] | undefined, r: FrameRange, fps: number): ExportJob['chapters'] {
  const from = frameToTime(r.f0, fps), to = frameToTime(r.f1, fps);
  const all = (markers ?? []).filter((m) => m.chapter && m.t < to).sort((a, b) => a.t - b.t);
  const before = all.filter((m) => m.t <= from).slice(-1);
  return [...before, ...all.filter((m) => m.t > from)].map((m) => ({ t: Math.max(0, m.t - from), name: m.name.trim() || 'Chapter' }));
}

/** Captions that begin or go on in the exported part. A hidden track counts: people hide it to upload the captions as a file instead. */
export function captionsIn(titles: Project['titles'], r: FrameRange, fps: number): Subtitle[] {
  const from = frameToTime(r.f0, fps), to = frameToTime(r.f1, fps);
  return spoken(titles.filter((t) => t.caption && !t.disabled).map((t) => ({ start: Math.max(0, t.start - from), end: Math.min(to, t.end) - from, text: t.text })));
}
