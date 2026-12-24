// Captions that fit their look: lines as long as people want them, but no longer than the letters allow, and blocks
// that keep their place in the picture whatever number of lines they have.
import { groupWords } from '@shared/audio';
import { layoutTitle } from '@shared/render';
import { fontEpoch } from '@shared/render/fonts';
import { frameToTime, timeToFrame } from '@shared/timing';
import type { Project, Title } from '@shared/types';
import { wordsOf } from '@shared/words';
import * as ops from '../../edit/ops';
import { spokenLength, timesOf, withTimes } from '../../edit/word-times';
import type { CaptionShape } from '../../speech/compose';
import { measure } from '../catalogue/title-styles';

type Look = Partial<Title> & Pick<Title, 'size'>;
type Frame = Pick<Project, 'width' | 'height'>;

const isLocked = (p: Project, t: Title) => !!p.tracks?.[`v${t.track ?? 1}`]?.locked;

/** Changes captions that are not on a locked track. */
function mapCaptions(p: Project, change: (t: Title) => Title): Project {
  const titles = p.titles.map((t) => (t.caption && !isLocked(p, t) ? change(t) : t));
  return titles.every((t, i) => t === p.titles[i]) ? p : { ...p, titles };
}

// ---------------------------------------------------------------- how much fits

const widths = new Map<string, number>(), SQUARE = { width: 1000, height: 1000 };
let epoch = 0;
/** Width of a line in ems, with the letters, capitals and spaces of a look. */
function emsOf(look: Look, line: string): number {
  if (epoch !== fontEpoch() || widths.size > 20_000) { epoch = fontEpoch(); widths.clear(); }
  const { font, weight, italic, uppercase, letterSpacing, highlight } = look, key = JSON.stringify([font, weight, italic, uppercase, letterSpacing, highlight?.mode, line]);
  let ems = widths.get(key);
  if (ems === undefined) {
    // So wide that no line breaks by itself.
    const { em, text } = layoutTitle({ font, weight, italic, uppercase, letterSpacing, highlight, id: '', text: line, start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', width: 1000 }, SQUARE, measure());
    widths.set(key, ems = text.w / em);
  }
  return ems;
}
/** Ems in one line. */
const roomOf = (p: Frame, look: Look) => ((look.width ?? 0.92) * p.width) / (look.size * p.height);

/** So many characters tell how wide the letters are on average. */
const SAMPLE = 240;
function sampleOf(texts: readonly string[]): string {
  let out = '';
  for (const t of texts) { if (out.length >= SAMPLE) break; out += `${t} `; }
  return out.replace(/\s+/g, ' ').slice(0, SAMPLE).trim() || 'The quick brown fox jumps over the lazy dog';
}
/** Characters of such texts that fit into one line of this look. */
export function lineRoom(p: Frame, look: Look, texts: readonly string[]): number {
  const sample = sampleOf(texts);
  return Math.max(4, Math.round((roomOf(p, look) / emsOf(look, sample)) * sample.length));
}
/** The lines people want, no longer than the look allows. */
const within = (p: Frame, look: Look, wish: CaptionShape, texts: readonly string[]): CaptionShape => ({ ...wish, maxChars: Math.min(wish.maxChars, lineRoom(p, look, texts)) });

/** No line breaks by itself, and there are not too many. A single word cannot be broken. */
function fits(p: Frame, look: Look, text: string, maxLines: number): boolean {
  const lines = text.split('\n');
  return lines.length <= maxLines && lines.every((l) => emsOf(look, l) <= roomOf(p, look) || wordsOf(l).length < 2);
}

/** So few captions with a line that is too wide are divided on their own; with more of them, all lines get shorter. */
const FEW = 0.03;

/** How captions were broken: as remembered, or else as they look. */
export function shapeOf(captions: readonly Title[]): CaptionShape {
  const known = captions.find((c) => c.broken)?.broken;
  if (known) return { maxChars: known.maxChars, maxLines: known.maxLines };
  let maxChars = 12, maxLines = 1;
  for (const { text } of captions) {
    const lines = text.trim().split('\n');
    maxLines = Math.max(maxLines, lines.length);
    for (const l of lines) maxChars = Math.max(maxChars, l.trim().length);
  }
  return { maxChars: Math.min(60, maxChars), maxLines };
}

/** The lines for new captions with these words, in the look they will get. */
export const shapeHere = (p: Project, wish: CaptionShape, texts: readonly string[]): CaptionShape =>
  within(p, (ops.captionsOf(p)[0] ?? ops.defaultCaptionStyle(p)) as Look, wish, texts);

// ---------------------------------------------------------------- where a block stands

/** The edge that stays where it is when a block grows: 1 the lower, -1 the upper one, 0 the middle. */
interface Hold { side: -1 | 0 | 1; at: number }
const sideOf = (y: number) => (y >= 0.6 ? 1 : y <= 0.4 ? -1 : 0);
/** Half of the height of a block, as a part of the picture. */
const halfOf = (p: Frame, t: Title): number => (layoutTitle(t, p, measure()).box.h * (t.scale ?? 1)) / p.height / 2;

/** Captions at one height were placed together, so for all of them the one with the fewest lines tells where that is. */
function holdsOf(p: Frame, captions: readonly Title[]): Map<string, Hold> {
  const least = new Map<number, number>();
  for (const c of captions) least.set(c.y, Math.min(least.get(c.y) ?? Infinity, halfOf(p, c)));
  return new Map(captions.map((c) => { const side = sideOf(c.y); return [c.id, { side, at: c.y + side * least.get(c.y)! }]; }));
}

/** Space between a block and the edge of the picture. */
const EDGE = 0.02;
function held(p: Frame, t: Title, { side, at }: Hold): Title {
  if (t.keyframes?.y?.length) return t;
  const half = halfOf(p, t), low = EDGE + half, y = low > 0.5 ? 0.5 : Math.min(1 - low, Math.max(low, at - side * half));
  return Math.abs(y - t.y) < 5e-4 ? t : { ...t, y: Math.round(y * 1e4) / 1e4 };
}

/** Lets captions that got higher or lower, and new parts of them, stand where they stood in `was`. */
export function holdCaptions(p: Project, was: Project): Project {
  const before = ops.captionsOf(was), old = new Map(before.map((c) => [c.id, c])), holds = holdsOf(was, before);
  return mapCaptions(p, (t) => {
    const same = old.get(t.id), from = same ?? before.find((c) => c.track === t.track && c.start <= t.start + 1e-6 && t.start < c.end);
    // One that has its height still has its place too, wherever people have put it.
    if (!from || t === same || (same?.y === t.y && Math.abs(halfOf(was, same) - halfOf(p, t)) < 1e-4)) return t;
    return held(p, t, holds.get(from.id)!);
  });
}

/** Where all captions can be put at once: `at` is the place of the edge that `side` names. */
export const PLACES = [
  { value: 'top', label: 'Top', side: -1, at: 0.09 }, { value: 'middle', label: 'Middle', side: 0, at: 0.5 },
  { value: 'lower', label: 'Lower', side: 1, at: 0.75 }, { value: 'bottom', label: 'Bottom', side: 1, at: 0.9 },
] as const;
export type CaptionPlace = (typeof PLACES)[number]['value'];
export function placeOf(p: Frame, captions: readonly Title[]): CaptionPlace | null {
  const hold = captions[0] && holdsOf(p, captions).get(captions[0].id)!;
  return PLACES.find((x) => hold && x.side === hold.side && Math.abs(x.at - hold.at) < 0.02)?.value ?? null;
}
export function putCaptions(p: Project, place: CaptionPlace): Project {
  const hold = PLACES.find((x) => x.value === place)!;
  return mapCaptions(p, (t) => held(p, t.x === 0.5 ? t : { ...t, x: 0.5 }, hold));
}

// ---------------------------------------------------------------- breaking again

interface Word { text: string; start: number; end: number; pause: number; of: Title; first: boolean; last: boolean; /** The time was measured, not estimated. */ known: boolean }
/** A hole people see between two captions is a pause of the speaker. */
const HOLE = 0.35, PAUSE = 1;
/** Seconds between the start of a word, its usual length and the next word. How long it really was nobody knows any more, so a short rest means nothing. */
const silence = (rest: number) => (rest >= PAUSE ? rest : Math.max(0, rest - 0.25));

/** The words of some captions one after the other, each with its time. */
function wordsIn(captions: readonly Title[]): Word[] {
  const out: Word[] = [];
  for (const c of captions) {
    const words = wordsOf(c.text), known = timesOf(c), lengths = words.map(spokenLength), all = lengths.reduce((a, b) => a + b, 0);
    let before = 0;
    words.forEach((text, i) => {
      const start = c.start + (known ? known[i] : ((c.end - c.start) * before) / all), last = out.at(-1), gap = last && !i ? c.start - last.of.end : 0;
      if (last) last.end = Math.min(last.end, Math.max(last.start, start));
      out.push({ text, start, end: start + lengths[i], pause: gap >= HOLE ? PAUSE : last && known && last.known ? silence(start - last.end) : Math.max(0, gap), of: c, first: !i, last: i === words.length - 1, known: !!known });
      before += lengths[i];
    });
  }
  return out;
}

interface Group { from: number; to: number; text: string }
function divide(p: Frame, look: Look, words: readonly Word[], shape: CaptionShape): Group[] {
  const isFine = (g: Group) => g.to - g.from < 2 || fits(p, look, g.text, shape.maxLines);
  let groups = groupWords(words, shape);
  for (let maxChars = shape.maxChars - 1; maxChars >= shape.maxChars * 0.7 && groups.filter((g) => !isFine(g)).length > groups.length * FEW; maxChars--) groups = groupWords(words, { ...shape, maxChars });
  return groups.flatMap((g) => (isFine(g) ? [g] : divide(p, look, words.slice(g.from, g.to), { ...shape, maxChars: Math.max(1, Math.min(shape.maxChars, g.text.length) - 2) }).map((x) => ({ ...x, from: x.from + g.from, to: x.to + g.from }))));
}

/** What takes the place of each of the captions, by id. null: nothing is different. `keep`: ids that go on in whatever holds their first word. */
function brokenAgain(p: Project, captions: readonly Title[], shape: CaptionShape, keep?: ReadonlySet<string>): Map<string, Title[]> | null {
  const words = wordsIn(captions), groups = words.length ? divide(p, captions[0], words, shape) : [], frame = (t: number) => timeToFrame(t, p.fps), starts: number[] = [];
  for (const g of groups) { const w = words[g.from]; starts.push(Math.max(w.first ? frame(w.of.start) : frame(w.start), (starts.at(-1) ?? -1) + 1)); }
  const ends = groups.map((g, i) => { const w = words[g.to - 1]; return w.last ? frame(w.of.end) : starts[i + 1]; });
  // More parts than there are frames.
  if (starts.some((a, i) => a >= ends[i])) return null;
  const next = new Map(captions.map((c): [string, Title[]] => [c.id, c.text.trim() ? [] : [c]]));
  const begun = new Set(groups.map((g) => words[g.from].of.id)), kept = new Map<number, string>();
  for (const id of keep ?? []) if (!begun.has(id)) {
    const at = groups.findIndex((g) => words.slice(g.from, g.to).some((w) => w.of.id === id));
    if (at >= 0 && !keep!.has(words[groups[at].from].of.id)) kept.set(at, id);
  }
  groups.forEach((g, i) => {
    const part = words.slice(g.from, g.to), { of } = part[0], heirs = next.get(of.id)!, start = frameToTime(starts[i], p.fps);
    const isWhole = part[0].first && part.at(-1)!.last && part.at(-1)!.of === of;
    // Lines that people have broken at another place stay as they are.
    if (isWhole && of.text.trim().split('\n').length === g.text.split('\n').length && fits(p, of, of.text, shape.maxLines)) heirs.push(of);
    else heirs.push(withTimes({ ...of, id: kept.get(i) ?? (heirs.length ? ops.newId() : of.id), text: g.text, start, end: frameToTime(ends[i], p.fps) }, part.every((w) => w.known) ? part.map((w) => w.start - start) : null));
  });
  return captions.every((c) => next.get(c.id)![0] === c) ? null : next;
}

/** Captions that may share their words: neighbours on one track that look the same and stand at the same place. */
function runsOf(p: Project, only?: ReadonlySet<string>): Title[][] {
  const list = ops.captionsOf(p).filter((c) => !isLocked(p, c) && (!only || only.has(c.id))), holds = holdsOf(p, list);
  const runs = new Map<number | undefined, { key: string; captions: Title[] }[]>();
  for (const c of list) {
    const key = JSON.stringify([{ ...ops.captionStyle(c), y: holds.get(c.id)!.at.toFixed(2) }, !!c.disabled, c.keyframes ? c.id : 0]), track = runs.get(c.track) ?? [], last = track.at(-1);
    if (last?.key === key) last.captions.push(c); else track.push({ key, captions: [c] });
    runs.set(c.track, track);
  }
  return [...runs.values()].flat().map((r) => r.captions);
}

const isSame = (a: Title['broken'], b: Title['broken']): boolean => a?.maxChars === b?.maxChars && a?.maxLines === b?.maxLines && a?.doubled === b?.doubled;

/** Nobody can read what stays for less than so many seconds, or a small word on its own. */
const FLASH = 0.7, SMALL = 6;
const isFlash = (c: Title): boolean => c.end - c.start < FLASH || (wordsOf(c.text).length < 2 && c.text.trim().length <= SMALL && !/[.!?…]$/.test(c.text.trim()));
/** A single one, or up to this share of all, is part of how people speak: no reason for other lines than people have chosen. */
const SOME = 0.1;

interface FitOptions {
  /** New lines people want. */
  wish?: CaptionShape;
  only?: ReadonlySet<string>;
  /** Selected ones stay selected, also when they are joined with the one before. */
  keep?: ReadonlySet<string>;
  /** A style was chosen: if single lines in its letters would be too short to read, captions get two. Another style goes back to one. */
  styled?: boolean;
}

/**
 * Breaks captions anew where their look or the wish for other lines asks for it, and keeps every block at its place.
 * `was` is the project before the change. It works on words and their times, so captions are joined as well as
 * divided, and what people have corrected in the text stays. What still fits is left alone.
 */
export function fitCaptions(p: Project, was: Project, { wish, only, keep, styled }: FitOptions = {}): Project {
  const old = new Map(ops.captionsOf(was).map((c) => [c.id, c])), next = new Map<string, Title[]>();
  for (const run of runsOf(p, only)) {
    const earlier = run.flatMap((c) => old.get(c.id) ?? []), before = earlier.length ? earlier : run, made = shapeOf(before), texts = run.map((c) => c.text);
    const then = within(was, before[0], made, texts), doubled = !wish && !!before.find((c) => c.broken)?.broken?.doubled;
    /** What takes the place of each caption with these lines. null: nothing is different. */
    const brokenTo = (want: CaptionShape): Map<string, Title[]> | null => {
      const now = within(p, run[0], want, texts), isOther = now.maxChars !== then.maxChars || now.maxLines !== then.maxLines;
      const tooWide = run.filter((c) => !fits(p, c, c.text, now.maxLines)), parts = isOther || tooWide.length > run.length * FEW ? [run] : tooWide.map((c) => [c]);
      const changed = parts.flatMap((part) => brokenAgain(p, part, now, keep) ?? []);
      return changed.length ? new Map([...run.map((c): [string, Title[]] => [c.id, [c]]), ...changed.flatMap((m) => [...m])]) : null;
    };
    let want: NonNullable<Title['broken']> = wish ?? (doubled ? { ...made, ...(styled ? { maxLines: 1 } : { doubled }) } : made), heirs = brokenTo(want);
    if (styled && want.maxLines === 1) {
      const two = { ...want, maxLines: 2, doubled: true }, other = brokenTo(two), all = (m: typeof heirs) => (m ? [...m.values()].flat() : run), flashes = all(heirs).filter(isFlash).length;
      if (flashes > Math.max(1, all(heirs).length * SOME) && all(other).filter(isFlash).length <= flashes / 2) { want = two; heirs = other; }
    }
    // All of them, so that another look later starts from the same wish.
    for (const [id, list] of heirs ?? []) next.set(id, list.map((t) => (isSame(t.broken, want) ? t : { ...t, broken: want })));
  }
  return holdCaptions(next.size ? { ...p, titles: p.titles.flatMap((c) => next.get(c.id) ?? [c]) } : p, was);
}

/** What decides where lines break, and what else makes a block higher. */
const BREAKS = ['size', 'font', 'weight', 'italic', 'uppercase', 'letterSpacing', 'width', 'highlight'] as const satisfies readonly (keyof Title)[];
const HEIGHT = ['text', 'lineHeight', 'box'] as const satisfies readonly (keyof Title)[];
/** After a change that was made with all kinds of titles in mind: does for the captions among them what they need. */
export function refitCaptions(p: Project, was: Project, keep: ReadonlySet<string>, styled = false): Project {
  if (p.titles === was.titles) return p;
  const old = new Map(ops.captionsOf(was).map((c) => [c.id, c])), changed = p.titles.flatMap((t) => { const before = t.caption && old.get(t.id); return before && before !== t ? [[before, t]] : []; });
  const isOther = (keys: readonly (keyof Title)[]) => changed.some(([a, b]) => keys.some((k) => a[k] !== b[k]));
  return isOther(BREAKS) ? fitCaptions(p, was, { keep, styled }) : isOther(HEIGHT) ? holdCaptions(p, was) : p;
}

/** New captions come to stand where the others are, or else where a single line would, and know how they were made. */
export function settleNewCaptions(p: Project, was: Project, ids: readonly string[], wish: CaptionShape): Project {
  const only = new Set(ids), first = p.titles.find((t) => only.has(t.id)), before = ops.captionsOf(was), old = new Set(before.map((c) => c.id));
  if (!first) return p;
  const side = sideOf(first.y), hold: Hold = before.length ? holdsOf(was, before).get(before[0].id)! : { side, at: first.y + side * halfOf(p, { ...first, text: 'A' }) };
  const known = mapCaptions(p, (t) => (only.has(t.id) ? { ...t, broken: wish } : t)), fitted = fitCaptions(known, known, { only });
  return mapCaptions(fitted, (t) => (old.has(t.id) ? t : held(fitted, t, hold)));
}
