// Where every line, word and letter of a title goes. Positions are project pixels around the title's centre.
import type { Project, Title } from '../types';
import { wordStarts } from '../words';
import { clamp } from './draw';
import type { Ctx2D } from './env';
import { canvasFont, capHeight, fontEpoch, hasItalic } from './fonts';

export interface TitleGlyph {
  text: string;
  /** Left edge and width including the space to the next letter. */
  x: number; w: number;
  /** Position in the title's text. */
  index: number;
  /** Index into TitleLayout.words, -1 for spaces. */
  word: number;
}
export interface TitleWord {
  text: string; line: number; x: number; w: number;
  /** Range in the line's glyphs. */
  from: number; to: number;
  /** The rest of a word that was too long for the line before. */
  rest?: boolean;
}
export interface TitleLine {
  text: string;
  x: number; w: number;
  /** Middle of the capital letters, and the baseline. */
  y: number; baseline: number;
  rtl: boolean;
  /** Letters join or stack, so they must be drawn as whole words. */
  joined: boolean;
  glyphs: TitleGlyph[];
}
export interface TitleLayout {
  key: string;
  /** Font size in project pixels: the title's `size`, or less when a word would not fit on a line. */
  em: number;
  font: string;
  /** The font has no italics: slant the letters when drawing. */
  slant: boolean;
  /** Pixels between letters. */
  spacing: number;
  cap: number;
  lineStep: number;
  lines: TitleLine[];
  words: TitleWord[];
  /** Around the capital letters of all lines, without the background box. */
  text: { x: number; y: number; w: number; h: number };
  /** Everything people would call "the title": text with ascenders and descenders, or its background box. */
  box: { x: number; y: number; w: number; h: number };
  /** Where a text cursor can stand: before each character, and at the end of each line. */
  carets: { index: number; line: number; x: number; top: number; bottom: number }[];
}

const REF = 200;
/** A word that is wider than the line makes the text smaller, down to this part of its size. Only then is it cut. */
const SMALLEST = 0.5;
const JOINED = /[\u0590-\u08ff\u0900-\u0dff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufeff]/;
const RTL = /[\u0590-\u08ff\ufb1d-\ufeff]/;
const LTR = /[A-Za-z\u00c0-\u024f\u0370-\u052f\u3040-\u9fff\uac00-\ud7af]/;

// Always the same language: the layout must not depend on the one of the browser or the server.
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Prepares a context for text in one style. `px` is the font size. */
export function setTextStyle(ctx: Ctx2D, font: string, spacing: number) {
  ctx.font = font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  if ('fontKerning' in ctx) ctx.fontKerning = 'normal';
  if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision';
}

/** Extra room between words, in ems, so that the marked or grown word does not touch its neighbours. */
const WORD_GAP: Partial<Record<NonNullable<Title['highlight']>['mode'], number>> = { box: 0.16, pop: 0.13 };
const wordGap = (t: Title) => WORD_GAP[t.highlight?.mode ?? 'none'] ?? 0;

const widths = new Map<string, number>();
/** Measures at one fixed size, so the layout is the same at every resolution. Result in ems. */
function measurer(ctx: Ctx2D, t: Title) {
  const font = canvasFont(t.font, t.weight, !!t.italic, REF, t.text), spacing = t.letterSpacing ?? 0, gap = wordGap(t);
  let ready = false;
  const plain = (text: string, rtl: boolean) => {
    if (!text) return 0;
    const key = `${font}|${spacing}|${rtl ? 1 : 0}|${text}`;
    let w = widths.get(key);
    if (w == null) {
      if (!ready) { setTextStyle(ctx, font, spacing * REF); ready = true; }
      ctx.direction = rtl ? 'rtl' : 'ltr';
      w = ctx.measureText(text).width / REF;
      if (widths.size > 20_000) widths.clear();
      widths.set(key, w);
    }
    return w;
  };
  return gap ? (text: string, rtl: boolean) => plain(text, rtl) + gap * (text.match(/\s/g)?.length ?? 0) : plain;
}

interface Char { text: string; index: number; space: boolean; /** A word begins here. */ start: boolean }

function charsOf(text: string, from: number, upper: boolean): Char[] {
  const starts = new Set(wordStarts(text));
  return Array.from(graphemes.segment(text), (g) => ({
    text: upper ? g.segment.toUpperCase() : g.segment, index: from + g.index, space: /^\s+$/.test(g.segment), start: starts.has(g.index),
  }));
}

/** Places where a line may be broken: the start of each word but the first, as indexes into `chars`. */
const breakPoints = (chars: Char[]): Set<number> => new Set(chars.flatMap((c, i) => (i && c.start ? [i] : [])));

function wrap(chars: Char[], max: number, measure: (s: string) => number): Char[][] {
  const lines: Char[][] = [];
  const textOf = (part: Char[]) => part.map((c) => c.text).join('').trimEnd();
  const points = breakPoints(chars);
  let start = 0, lastBreak = 0;
  for (let i = 1; i <= chars.length; i++) {
    if (points.has(i)) {
      if (measure(textOf(chars.slice(start, i))) > max && lastBreak > start) { lines.push(chars.slice(start, lastBreak)); start = lastBreak; }
      lastBreak = i;
    }
    if (i === chars.length && measure(textOf(chars.slice(start))) > max && lastBreak > start) { lines.push(chars.slice(start, lastBreak)); start = lastBreak; }
  }
  lines.push(chars.slice(start));
  // A single word that is still too long is cut where it reaches the edge.
  return lines.flatMap((line) => {
    if (measure(textOf(line)) <= max) return [line];
    const parts: Char[][] = [];
    let from = 0;
    for (let i = 1; i <= line.length; i++) {
      if (i - from > 1 && measure(textOf(line.slice(from, i))) > max) { parts.push(line.slice(from, i - 1)); from = i - 1; }
    }
    parts.push(line.slice(from));
    return parts;
  });
}

/** Centred lines of about equal length look better than a full line with one word below it. */
function balanced(chars: Char[], max: number, measure: (s: string) => number): Char[][] {
  let best = wrap(chars, max, measure);
  if (best.length < 2 || best.length > 8) return best;
  // Never so narrow that a word would have to be cut.
  for (let lo = Math.max(max / best.length, widestWord(chars, measure)), hi = max; hi - lo > 0.15;) {
    const mid = (lo + hi) / 2, lines = wrap(chars, mid, measure);
    if (lines.length === best.length) { best = lines; hi = mid; } else lo = mid;
  }
  return best;
}

/** Width of the widest word. */
function widestWord(chars: Char[], measure: (s: string) => number): number {
  const ends = [...breakPoints(chars), chars.length];
  return Math.max(0, ...ends.map((end, i) => measure(chars.slice(ends[i - 1] ?? 0, end).map((c) => c.text).join('').trimEnd())));
}

/** State of the fonts the caches below belong to. */
let epoch = 0;
const layouts = new Map<string, TitleLayout>();
const LAYOUTS = 400;
const byTitle = new WeakMap<Title, { w: number; h: number; epoch: number; layout: TitleLayout }>();

/** Layout of a title at its own `size`; keyframes for size scale the result. `ctx` is only used to measure. */
export function layoutTitle(t: Title, project: Pick<Project, 'width' | 'height'>, ctx: Ctx2D): TitleLayout {
  const { width: W, height: H } = project;
  if (epoch !== fontEpoch()) { epoch = fontEpoch(); widths.clear(); layouts.clear(); }
  const known = byTitle.get(t);
  if (known && known.w === W && known.h === H && known.epoch === epoch) return known.layout;
  const box = t.box && t.box.opacity > 0 ? t.box : undefined;
  const key = JSON.stringify([t.text, t.size, t.font, t.weight, t.italic, t.uppercase, t.align, t.lineHeight, t.letterSpacing, t.width, box?.padX, box?.padY, box?.mode, wordGap(t), W, H]);
  let layout = layouts.get(key);
  if (layout) layouts.delete(key);
  else {
    ctx.save();
    layout = compute(t, W, H, ctx, key);
    ctx.restore();
  }
  layouts.set(key, layout);
  if (layouts.size > LAYOUTS) layouts.delete(layouts.keys().next().value!);
  byTitle.set(t, { w: W, h: H, epoch, layout });
  return layout;
}

function compute(t: Title, W: number, H: number, ctx: Ctx2D, key: string): TitleLayout {
  const measure = measurer(ctx, t);
  const isRtl = (s: string) => { const r = s.search(RTL), l = s.search(LTR); return r >= 0 && (l < 0 || r < l); };

  let at = 0;
  const paragraphs = t.text.split('\n').map((paragraph) => {
    const text = paragraph.replace(/\r$/, ''), from = at, rtl = isRtl(text);
    at += paragraph.length + 1;
    return { chars: charsOf(text, from, !!t.uppercase), end: from + text.length, rtl, measure: (s: string) => measure(s, rtl) - (t.letterSpacing ?? 0) };
  });
  const wanted = Math.max(1, t.size * H), room = (t.width ?? 0.92) * W;
  const widest = Math.max(0, ...paragraphs.map((p) => widestWord(p.chars, p.measure)));
  const em = wanted * clamp(room / (widest * wanted), SMALLEST, 1);
  const spacing = (t.letterSpacing ?? 0) * em, lineStep = (t.lineHeight ?? 1.15) * em;
  const cap = capHeight(ctx, t.font, t.weight, !!t.italic) * em;

  // A little more than the room, so that rounding never cuts the word the size was made for.
  const max = (room / em) * (1 + 1e-9), breakLines = (t.align ?? 'center') === 'center' ? balanced : wrap;
  const rows = paragraphs.flatMap(({ chars, end, rtl, measure: width }) => {
    const parts = breakLines(chars, max, width);
    return parts.map((part, i) => ({ chars: part, end: parts[i + 1]?.[0]?.index ?? end, rtl }));
  });

  const words: TitleWord[] = [];
  const middle = (rows.length - 1) / 2;
  const lines = rows.map(({ chars, rtl }, i): TitleLine => {
    let count = chars.length;
    while (count > 0 && chars[count - 1].space) count--;
    const text = chars.slice(0, count).map((c) => c.text).join('');
    const w = Math.max(0, measure(text, rtl) * em - spacing);
    const joined = JOINED.test(text);
    const y = (i - middle) * lineStep;
    let prefix = '', before = 0, word = -1;
    const glyphs = chars.map((c, n): TitleGlyph => {
      prefix += c.text;
      const after = measure(prefix, rtl) * em, width = after - before;
      if (c.space) word = -1;
      else if (word < 0 || c.start) {
        words.push({ text: '', line: i, x: 0, w: 0, from: n, to: n, ...(!c.start && { rest: true }) });
        word = words.length - 1;
      }
      const g = { text: c.text, x: rtl ? w - after : before, w: width, index: c.index, word };
      before = after;
      if (word >= 0) { words[word].text += c.text; words[word].to = n + 1; }
      return g;
    });
    return { text, x: 0, w, y, baseline: y + cap / 2, rtl, joined, glyphs };
  });

  const longest = Math.max(0, ...lines.map((l) => l.w));
  const align = t.align ?? 'center';
  for (const l of lines) {
    l.x = align === 'left' ? -longest / 2 : align === 'right' ? longest / 2 - l.w : -l.w / 2;
    for (const g of l.glyphs) g.x += l.x;
  }
  for (const w of words) {
    const part = lines[w.line].glyphs.slice(w.from, w.to);
    w.x = Math.min(...part.map((g) => g.x));
    w.w = Math.max(...part.map((g) => g.x + g.w)) - w.x - spacing;
  }

  const half = middle * lineStep + cap / 2;
  const text = { x: -longest / 2, y: -half, w: longest, h: 2 * half };
  const b = t.box && t.box.opacity > 0 ? t.box : undefined;
  const padX = b ? b.padX * em : 0.06 * em, padY = b ? b.padY * em : 0.24 * em;
  const carets = lines.flatMap((l, i) => {
    const top = l.y - cap / 2 - 0.2 * em, bottom = l.y + cap / 2 + 0.2 * em;
    const stops = l.glyphs.map((g) => ({ index: g.index, line: i, x: l.rtl ? g.x + g.w : g.x, top, bottom }));
    const last = l.glyphs.at(-1);
    return [...stops, { index: rows[i].end, line: i, x: last ? (l.rtl ? last.x : last.x + last.w - spacing) : l.x, top, bottom }];
  });
  return {
    key: `${key}|${epoch}`, em, font: canvasFont(t.font, t.weight, !!t.italic, em, t.text), slant: !!t.italic && !hasItalic(t.font), spacing, cap, lineStep, lines, words, text,
    box: { x: text.x - padX, y: text.y - padY, w: text.w + 2 * padX, h: text.h + 2 * padY }, carets,
  };
}

/**
 * `x` for a changed title so that its aligned edge stays where it was: left-aligned titles keep their left edge when
 * their text gets longer. x, y is always the middle of a title, whatever its alignment.
 */
export function keepEdge(before: Title, after: Title, project: Pick<Project, 'width' | 'height'>, ctx: Ctx2D): number {
  const align = after.align ?? 'center';
  if (align === 'center') return after.x;
  const width = (t: Title) => (layoutTitle(t, project, ctx).box.w * (t.scale ?? 1)) / project.width;
  return after.x + ((align === 'left' ? 1 : -1) * (width(after) - width(before))) / 2;
}

/**
 * Start and end of each word in seconds, for the spoken-word highlight. `said`: when each word is said (Title.wordTimes).
 * Without it, or when it was made for other words, they are spread over `length` by the number of letters.
 */
export function wordTimes(layout: TitleLayout, length: number, said?: readonly number[]): [number, number][] {
  const { words } = layout;
  if (said && said.length === words.filter((w) => !w.rest).length) {
    let i = -1;
    const starts = words.map((w) => said[w.rest ? i : ++i]);
    return starts.map((from, n) => [from, starts[n + 1] ?? Math.max(from, length)]);
  }
  // Short words still take time to say, and there is a breath after punctuation.
  const weights = words.map((w) => 1.6 + w.text.length + (/[.,!?;:…。，！？]$/.test(w.text) ? 2.5 : 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let at = 0;
  return weights.map((w) => { const from = at; at += (w / total) * length; return [from, at]; });
}
