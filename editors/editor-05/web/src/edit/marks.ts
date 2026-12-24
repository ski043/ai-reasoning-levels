import type { AudioItem, Clip, Marker, Project } from '../../../shared/model/types.ts';
import { clipLength, localTimeOf, sourceTime } from '../../../shared/timeline/clip.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { entries, frame, lastEnd, mainEnd, moment, onGrid } from './model.ts';

/**
 * A marker belongs to what it was set on, so the chapters of a video are still right after the next cut.
 * Usually that is the picture. On the beat of a song it is the song, which stays when pictures are cut.
 */

const EPS = 1e-4;

/** Never moves by itself. */
export const FIXED = 'time';

/** Sounds at a moment that a marker can belong to. The selected one comes first, then music. */
export function soundsAt(p: Project, t: number, selected: ReadonlySet<string> = new Set()): AudioItem[] {
  const rank = (a: AudioItem): number => (selected.has(a.id) ? 0 : a.audio?.role === 'music' ? 1 : 2);
  return entries(p).filter((e) => e.list === 'audio' && t > e.start - EPS && t < e.end - EPS && !p.tracks?.[e.row]?.muted)
    .map((e) => e.item as AudioItem).sort((a, b) => rank(a) - rank(b) || b.volume - a.volume);
}

/** What a new marker belongs to: the selected sound, or music that is in the foreground. Without either, it is the picture. */
export function groundOf(p: Project, t: number, selected: ReadonlySet<string>): string | undefined {
  const first = soundsAt(p, t, selected)[0];
  if (!first) return undefined;
  return selected.has(first.id) || (first.audio?.role === 'music' && !first.audio.duck && !first.muted && first.volume >= 0.5) ? first.id : undefined;
}

/** Brings markers to other times. A chapter with nothing left of it, since the next one begins at the same cut, is gone. */
function place(p: Project, to: ReadonlyMap<string, Partial<Marker>>): Project {
  if (to.size === 0 || !p.markers) return p;
  const old = new Map(p.markers.map((m) => [m.id, m.t]));
  const half = frame(p) / 2;
  const all = p.markers.map((m) => (to.has(m.id) ? { ...m, ...to.get(m.id) } : m)).sort((a, b) => a.t - b.t || old.get(a.id)! - old.get(b.id)!);
  const chapters = all.filter((m) => m.chapter);
  const empty = new Set(chapters.filter((m, i) => {
    const next = chapters[i + 1];
    return next && next.t - m.t < half && old.get(next.id)! - old.get(m.id)! >= half;
  }));
  return { ...p, markers: all.filter((m) => !empty.has(m)) };
}

/** Markers on pictures stay with them when clips of the main track change. If a picture was cut out, they lie at the cut. */
export function relinkMarks(before: Project, after: Project, old: readonly Clip[], now: ReadonlyMap<string, Clip>): Project {
  const to = new Map<string, Partial<Marker>>();
  const end = mainEnd(before);
  for (const m of before.markers ?? []) {
    // One that lies right at the end of the video stays at its end.
    if (m.on || m.t > end + frame(before) / 2) continue;
    const found = old.findIndex((c) => m.t < c.start + clipLength(c) - EPS);
    const i = found < 0 ? old.length - 1 : found;
    const next = now.get(old.slice(i).find((c) => now.has(c.id))?.id ?? '');
    let t = Math.min(m.t, next ? next.start : mainEnd(after));
    if (next?.id === old[i].id) {
      // In a gap it keeps its distance to the next clip, as long as there is a gap.
      const free = after.clips.reduce((end, c) => (c.start < next.start - EPS ? Math.max(end, c.start + clipLength(c)) : end), 0);
      t = m.t < old[i].start ? Math.max(Math.min(free, next.start), next.start + m.t - old[i].start) : moment(old[i], next, m.t);
    }
    if (Math.abs(t - m.t) > EPS) to.set(m.id, { t: Math.max(0, onGrid(after, t)) });
  }
  return place(after, to);
}

/** Markers after parts of the timeline that were cut out. The parts come in order, the last one first. */
export function cutMarks(p: Project, cuts: readonly (readonly [number, number])[]): Project {
  const to = new Map<string, Partial<Marker>>();
  for (const m of p.markers ?? []) {
    if (m.on) continue;
    const t = cuts.reduce((at, [a, b]) => (at >= b - EPS ? at - (b - a) : Math.min(at, Math.max(a, 0))), m.t);
    if (Math.abs(t - m.t) > EPS) to.set(m.id, { t: roundTime(Math.max(0, t)) });
  }
  return place(p, to);
}

/** Markers on sounds go along with them, whatever moved the sound. If it is gone, they stay where they are. */
export function followSounds(before: Project, after: Project): Project {
  if (before.audio === after.audio || !after.markers?.some((m) => m.on && m.on !== FIXED)) return after;
  const untouched = new Set(before.markers);
  const known = new Set(before.audio.map((a) => a.id));
  const to = new Map<string, Partial<Marker>>();
  for (const m of after.markers) {
    const old = m.on && untouched.has(m) ? before.audio.find((a) => a.id === m.on) : undefined;
    if (!old) continue;
    const now = after.audio.find((a) => a.id === old.id);
    if (now === old) continue;
    const source = sourceTime(old, m.t - old.start);
    const holds = (a: AudioItem): boolean => a.mediaId === old.mediaId && source > a.in - EPS && source < a.out + EPS;
    // Where the sound was cut in two, the marker may lie in the other half.
    const part = now && holds(now) ? now : after.audio.filter((a) => !known.has(a.id) && holds(a)).sort((a, b) => Math.abs(a.start - m.t) - Math.abs(b.start - m.t))[0] ?? now;
    const t = !part ? m.t : part.start + (part.mediaId === old.mediaId ? localTimeOf(part, source) : m.t - old.start);
    const on = part?.id ?? FIXED;
    if (Math.abs(t - m.t) > EPS || on !== m.on) to.set(m.id, { t: Math.abs(t - m.t) > EPS ? Math.max(0, onGrid(after, t)) : m.t, on });
  }
  return place(after, to);
}

export const stamp = (t: number): string => { const s = Math.floor(t + 1e-3); const h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${h ? String(Math.floor((s % 3600) / 60)).padStart(2, '0') : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Chapters as they are written into a description. The first one has to begin at 0:00, and every time can only be there once. */
function listed(p: Project): { t: number; name: string }[] {
  const end = lastEnd(p);
  const chapters = (p.markers ?? []).filter((m) => m.chapter && (end === 0 || m.t < end - 0.05)).sort((a, b) => a.t - b.t);
  if (chapters.length === 0) return [];
  const all = chapters[0].t >= 1 ? [{ t: 0, name: 'Intro' }, ...chapters] : [{ ...chapters[0], t: 0 }, ...chapters.slice(1)];
  return all.filter((c, i) => i + 1 === all.length || stamp(all[i + 1].t) !== stamp(c.t));
}

/** The list YouTube reads from the description. */
export const chapterText = (p: Project): string => listed(p).map((c) => `${stamp(c.t)} ${c.name || 'Chapter'}`).join('\n');

/** YouTube shows chapters only from three on, and if none of them is shorter than ten seconds. */
export function chaptersShown(p: Project): boolean {
  const all = [...listed(p).map((c) => Math.floor(c.t + 1e-3)), lastEnd(p)];
  return all.length > 3 && all.every((t, i) => i === 0 || t - all[i - 1] >= 10);
}
