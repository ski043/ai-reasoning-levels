// Titles, shapes, adjustment layers, hidden areas and captions.
import type { Overlay, Project, Shape, Title, TitleStyle } from '@shared/types';
import { wordsOf } from '@shared/words';
import { setProps, type ItemPatch } from './props';
import { shiftTimes, timesOf, withTimes } from './word-times';
import { endOf, isCaption, newId, Work, type Ctx, type Edit, type Node } from './work';

/** Seconds a new title, shape or layer lasts. */
export const TITLE_LENGTH = 4;

export interface AddTitle { time: number; length?: number; track?: string; props?: Partial<Omit<Title, 'id' | 'start' | 'end' | 'track'>> }

const lane = (key?: string) => (key?.[0] === 'v' ? Number(key.slice(1)) : undefined);

/** Track for something that has to be seen: in front of everything there. */
const frontTrack = (w: Work, a: number, b: number, key?: string) => w.usableTrack('v', lane(key) ?? w.stackAt(a, b).top + 1);

export function addTitle(p: Project, ctx: Ctx, o: AddTitle): Edit {
  const w = new Work(p, ctx), a = w.frame(Math.max(0, o.time)), n = Math.max(1, w.frame(o.length ?? ctx.titleLength ?? TITLE_LENGTH));
  const title: Title = { text: 'Your text', x: 0.5, y: 0.5, size: titleSize(p, 0.1), color: '#ffffff', ...o.props, id: newId(), start: 0, end: 0 };
  w.add('title', title, a, n, frontTrack(w, a, a + n, o.track));
  return { project: w.finish(), select: [title.id] };
}

/** The same size for the eye in a tall picture as in a wide one. */
export const titleSize = (p: Pick<Project, 'width' | 'height'>, size: number) => Math.round(size * Math.min(1, p.width / p.height) * 1e4) / 1e4;

export interface AddLayer {
  kind: 'shape' | 'adjust' | 'blur';
  time: number;
  length?: number;
  track?: string;
  props?: Partial<Omit<Overlay, 'id' | 'kind' | 'start' | 'in' | 'out' | 'track' | 'mediaId'>>;
}

const DEFAULT_SHAPE: Shape = { type: 'rect', w: 0.4, h: 0.25, fill: '#ff6b35' };
const DEFAULT_BLUR: NonNullable<Overlay['blur']> = { style: 'blur', amount: 0.6, shape: 'rect', w: 0.25, h: 0.25 };

/** Adds a shape, an adjustment layer or a hidden (blurred) area. */
export function addLayer(p: Project, ctx: Ctx, o: AddLayer): Edit {
  const w = new Work(p, ctx), a = w.frame(Math.max(0, o.time)), n = Math.max(1, w.frame(o.length ?? ctx.titleLength ?? TITLE_LENGTH));
  const item: Overlay = {
    volume: 1, fadeIn: 0, fadeOut: 0,
    ...(o.kind === 'shape' ? { shape: DEFAULT_SHAPE } : o.kind === 'blur' ? { blur: DEFAULT_BLUR } : {}),
    ...o.props, id: newId(), kind: o.kind, track: 1, start: 0, in: 0, out: w.time(n),
  };
  w.add('overlay', item, a, n, frontTrack(w, a, a + n, o.track));
  return { project: w.finish(), select: [item.id] };
}

// ---------------------------------------------------------------- captions

export interface Cue { start: number; end: number; text: string; /** Timeline second at which each word is said, if known. */ said?: number[] }

const STYLE_KEYS: (keyof Title)[] = ['x', 'y', 'size', 'color', 'font', 'weight', 'italic', 'underline', 'uppercase', 'align', 'lineHeight', 'letterSpacing', 'width',
  'gradient', 'stroke', 'shadow', 'glow', 'box', 'highlight', 'rotation', 'opacity', 'scale', 'blend', 'animIn', 'animOut', 'animLoop'];

/** Look of a caption, without its words and times. */
export function captionStyle(t: Title): Partial<Title> {
  return Object.fromEntries(STYLE_KEYS.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
}

export const captionsOf = (p: Project): Title[] => p.titles.filter((t) => t.caption).sort((a, b) => a.start - b.start);

/** Easy to read on any picture; higher up in tall videos, where apps put their buttons at the bottom. */
export const defaultCaptionStyle = (p: Pick<Project, 'width' | 'height'>): Partial<Title> & TitleStyle => ({
  x: 0.5, y: p.height > p.width ? 0.72 : 0.87, size: titleSize(p, p.height > p.width ? 0.075 : 0.055), color: '#ffffff', weight: 700, width: 0.8,
  stroke: { color: '#000000', width: 0.12 },
});

/**
 * Adds captions on one track in front of everything. They take the look of the captions that are already there, and
 * their track, unless they are said at the same time: then they are a second version, such as another language.
 * `replace`: remove those first.
 */
export function addCaptions(p: Project, ctx: Ctx, cues: Cue[], o: { style?: Partial<Title>; replace?: boolean } = {}): Edit {
  const w = new Work(p, ctx);
  const old = w.nodes.filter((n) => n.kind === 'title' && (n.it as Title).caption && !w.isLocked(n));
  const style = o.style ?? (old.length ? captionStyle(old[0].it as Title) : defaultCaptionStyle(p));
  if (o.replace) for (const n of old) w.remove(n);
  const wanted = cues.filter((c) => c.text.trim() && c.end > c.start).sort((a, b) => a.start - b.start);
  if (!wanted.length) return { project: w.finish(), select: [] };
  const from = w.frame(wanted[0].start), to = w.frame(Math.max(...wanted.map((c) => c.end)));
  const there = old.filter((n) => !n.gone && n.track === old[0].track), length = (list: [number, number][]) => list.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
  const spans = wanted.map((c): [number, number] => [w.frame(c.start), w.frame(c.end)]);
  const covered = length(spans.flatMap(([a, b]) => there.map((n): [number, number] => [Math.max(a, n.a), Math.min(b, endOf(n))])));
  const track = old.length && covered * 2 <= length(spans) ? old[0].track : w.usableTrack('v', w.stackAt(from, to + 1).top + 1);
  const select: string[] = [];
  let free = 0;
  wanted.forEach((c, i) => {
    const a = Math.max(free, w.frame(Math.max(0, c.start)));
    const next = i + 1 < wanted.length ? Math.max(a + 1, w.frame(wanted[i + 1].start)) : Infinity;
    const end = Math.min(next, Math.max(a + 1, w.frame(c.end)));
    const title = { x: 0.5, y: 0.87, size: 0.055, color: '#ffffff', ...style, id: newId(), text: c.text.trim(), start: 0, end: 0, caption: true } as Title;
    w.add('title', withTimes(title, shiftTimes(c.said, w.time(a))), a, end - a, track);
    select.push(title.id);
    free = end;
  });
  return { project: w.finish(), select };
}

/** Joins captions (or any titles) into the first one, which then lasts until the end of the last. Captions between them come along. */
export function mergeCaptions(p: Project, ctx: Ctx, ids: string[]): Edit {
  const w = new Work(p, ctx), chosen = w.pick(ids).filter((n) => n.kind === 'title');
  if (chosen.length < 2) return { project: p, select: ids };
  const last = chosen[chosen.length - 1], between = (n: Node) => isCaption(n) && !w.isLocked(n) && chosen.every((x) => isCaption(x) && x.track === n.track) && n.a > chosen[0].a && n.a < last.a;
  const picked = w.nodes.filter((n) => chosen.includes(n) || between(n)).sort((a, b) => a.a - b.a);
  const [first, ...rest] = picked, end = Math.max(...picked.map(endOf));
  const parts = picked.filter((n) => (n.it as Title).text.trim()), times = parts.map((n) => shiftTimes(timesOf(n.it as Title) ?? undefined, w.time(first.a - n.a)));
  first.it = withTimes({ ...first.it as Title, text: parts.map((n) => (n.it as Title).text.trim()).join(' ') }, times.every((t) => t !== undefined) ? times.flat() : null);
  first.n = end - first.a;
  for (const n of rest) w.remove(n);
  return { project: w.finish(), select: [first.it.id] };
}

/** Splits a caption at a place in its text (for Enter in the text field): when the next word is said, or by the length of the words. */
export function splitCaptionText(p: Project, ctx: Ctx, id: string, at: number): Edit {
  const w = new Work(p, ctx), n = w.pick([id])[0];
  if (!n || n.kind !== 'title' || n.n < 2) return { project: p, select: [id] };
  const text = (n.it as Title).text, left = text.slice(0, at).trim(), right = text.slice(at).trim();
  if (!left || !right) return { project: p, select: [id] };
  const share = left.length / (left.length + right.length), times = timesOf(n.it as Title), count = wordsOf(left).length;
  const known = times && count + wordsOf(right).length === times.length ? times : null, start = n.a;
  const twin = w.split(n, start + Math.max(1, Math.min(n.n - 1, known ? w.frame(known[count]) : Math.round(n.n * share))));
  n.it = withTimes({ ...n.it as Title, text: left }, known?.slice(0, count));
  twin.it = withTimes({ ...twin.it as Title, text: right }, shiftTimes(known?.slice(count), w.time(twin.a - start)));
  return { project: w.finish(), select: [twin.it.id] };
}

/** Moves captions in time, all of them or some. They never go before 0; where two would overlap, the earlier one gets shorter. */
export function shiftCaptions(p: Project, ctx: Ctx, by: number, ids?: string[]): Project {
  const w = new Work(p, ctx), only = ids && new Set(ids);
  const picked = w.nodes.filter((n) => n.kind === 'title' && (n.it as Title).caption && !w.isLocked(n) && (!only || only.has(n.it.id)));
  if (!picked.length) return p;
  const d = Math.max(w.frame(by), -Math.min(...picked.map((n) => n.a)));
  for (const n of picked) n.a += d;
  return w.finish();
}

/** Changes the look of all captions at once. Words and times stay. */
export function styleCaptions(p: Project, patch: Partial<Title>): Project {
  const { text: _t, start: _s, end: _e, id: _i, track: _k, caption: _c, ...style } = patch;
  return setProps(p, captionsOf(p).map((c) => c.id), style as ItemPatch);
}

export const removeCaptions = (p: Project, ctx: Ctx): Project => {
  const w = new Work(p, ctx);
  for (const n of w.nodes) if (n.kind === 'title' && (n.it as Title).caption && !w.isLocked(n)) w.remove(n);
  return w.finish();
};

/** A title that is nothing but emoji: none of what belongs to letters has an effect on it. */
export const isSticker = (t: Pick<Title, 'text'>): boolean => EMOJI_ONLY.test(t.text) && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(t.text);
const EMOJI_ONLY = /^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\s\u{e0020}-\u{e007f}]|[0-9#*]\ufe0f?\u20e3)+$/u;
