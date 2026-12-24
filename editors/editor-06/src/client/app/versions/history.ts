// Choosing and describing earlier versions.
import { projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import type { ProjectVersion } from '../../state/api';
import { formatDuration } from '../../ui';
import { dayName, fpsText, NAMES, plural, sizeText } from '../words';

export interface Day { name: string; versions: ProjectVersion[] }

/** Of every minute only the last version: saving happens every few seconds, but nobody looks for seconds. */
export const lastOfMinutes = (list: ProjectVersion[]): ProjectVersion[] => list.filter((v, i) => i === 0 || v.savedAt.slice(0, 16) !== list[i - 1].savedAt.slice(0, 16));

/** Newest first, by day. */
export function byDay(list: ProjectVersion[], now = new Date()): Day[] {
  const days: Day[] = [];
  for (const v of list) {
    const name = dayName(v.savedAt, now);
    if (days.at(-1)?.name === name) days.at(-1)!.versions.push(v); else days.push({ name, versions: [v] });
  }
  return days;
}

const KINDS: { count(p: Project): number; one: string; many?: string }[] = [
  { one: 'clip', count: (p) => p.clips.length }, { one: NAMES.upper, many: NAMES.uppers, count: (p) => p.overlays?.length ?? 0 }, { one: 'title', count: (p) => p.titles.filter((t) => !t.caption).length },
  { one: 'caption', count: (p) => p.titles.filter((t) => t.caption).length }, { one: 'sound', count: (p) => p.audio.length },
];
/** "12 clips, 3 titles, 2 sounds" */
export const contentOf = (p: Project): string => KINDS.map((k) => ({ ...k, n: k.count(p) })).filter((k) => k.n > 0).map((k) => plural(k.n, k.one, k.many)).join(', ') || 'Empty';

export const SAME = 'The same as now';
/** What coming back to `old` would change, in words: "0:12 longer, 2 clips more, 1 title fewer". */
export function difference(now: Project, old: Project): string {
  const out: string[] = [], longer = projectDuration(old) - projectDuration(now);
  if (Math.abs(longer) >= 0.05) out.push(`${Math.abs(longer) < 9.95 ? `${Number(Math.abs(longer).toFixed(1))} s` : formatDuration(Math.abs(longer))} ${longer > 0 ? 'longer' : 'shorter'}`);
  for (const { count, one, many } of KINDS) { const n = count(old) - count(now); if (n) out.push(`${plural(Math.abs(n), one, many)} ${n > 0 ? 'more' : 'fewer'}`); }
  if (old.width !== now.width || old.height !== now.height) out.push(sizeText(old.width, old.height));
  if (old.fps !== now.fps) out.push(fpsText(old.fps));
  if (out.length) return out.join(', ');
  return sameContent(now, old) ? SAME : 'The same parts, but changed in place or look';
}
const sameContent = (a: Project, b: Project) => { const text = (p: Project) => JSON.stringify({ ...p, version: 0, name: '' }); return text(a) === text(b); };
