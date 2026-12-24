// Changes to captions that are more than one operation.
import { frameToTime, timeToFrame } from '@shared/timing';
import type { Project, Title } from '@shared/types';
import * as ops from '../../edit/ops';
import { shiftTimes, withTimes } from '../../edit/word-times';

export interface Find { text: string; matchCase: boolean; wholeWords: boolean }
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function pattern(f: Find): RegExp | null {
  if (!f.text) return null;
  const words = escaped(f.text).replace(/\s+/g, '\\s+');
  return new RegExp(f.wholeWords ? `(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])` : words, f.matchCase ? 'gu' : 'giu');
}
export const countMatches = (list: readonly Title[], f: Find): number => { const re = pattern(f); return re ? list.reduce((n, c) => n + (c.text.match(re)?.length ?? 0), 0) : 0; };
/** A caption whose words are all taken away goes too. */
export function replaceAll(p: Project, ctx: ops.Ctx, f: Find, by: string): Project {
  const re = pattern(f);
  if (!re) return p;
  let out = p;
  const empty: string[] = [];
  for (const c of ops.captionsOf(p)) {
    const text = c.text.replace(re, () => by).replace(/[^\S\n]{2,}/g, ' ').trim();
    if (!text) empty.push(c.id); else if (text !== c.text) out = ops.setProps(out, [c.id], { text });
  }
  return empty.length ? ops.deleteItems(out, ctx, empty, { ripple: false }) : out;
}

/**
 * Sets the start and end of a caption. Its neighbours give way instead of overlapping, but keep at least one frame.
 */
export function setTimes(p: Project, id: string, start: number, end: number): Project {
  const list = ops.captionsOf(p), at = list.findIndex((c) => c.id === id);
  if (at < 0) return p;
  const f = (t: number) => timeToFrame(t, p.fps), before = list[at - 1], after = list[at + 1];
  const a = Math.max(before ? f(before.start) + 1 : 0, f(start)), b = Math.min(after ? f(after.end) - 1 : Infinity, Math.max(a + 1, f(end)));
  if (b <= a) return p;
  const t = (frame: number) => frameToTime(frame, p.fps), change = new Map<string, Partial<Title>>([[id, { start: t(a), end: t(b) }]]);
  if (before && f(before.end) > a) change.set(before.id, { end: t(a) });
  if (after && f(after.start) < b) change.set(after.id, { start: t(b) });
  return { ...p, titles: p.titles.map((x) => {
    const next = change.get(x.id);
    return next ? withTimes({ ...x, ...next }, shiftTimes(x.wordTimes, (next.start ?? x.start) - x.start)) : x;
  }) };
}

/** Characters people have to read in a second. Above 20 most of them do not finish. */
export const readingSpeed = (c: Pick<Title, 'text' | 'start' | 'end'>): number => c.text.replace(/\s+/g, ' ').trim().length / Math.max(0.1, c.end - c.start);
export const TOO_FAST = 21;
