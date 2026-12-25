// Text, caption and shape drawing. Runs on a browser canvas and on the server canvas,
// so what you see in the preview is what gets exported.
import { cssColor, readColor } from './color.ts';
import { fontDef, fontString } from './fonts.ts';
import type { Shape, TextStyle } from './types.ts';

/** structural type satisfied by browser 2D contexts and @napi-rs/canvas */
export type Ctx = CanvasRenderingContext2D;

export interface Raster {
  /** identical content has an identical key */
  key: string;
  /** canvas size in pixels; the content is centred in it */
  width: number;
  height: number;
  draw(ctx: Ctx): void;
}

export interface LaidWord {
  text: string;
  /** offset from the left edge of the line */
  x: number;
  width: number;
  /** index of the word in the whole block */
  index: number;
}
export interface LaidLine {
  text: string;
  width: number;
  words: LaidWord[];
  /** written right to left (Hebrew, Arabic) */
  rtl: boolean;
  /** characters of the source consumed by the break after this line (space or newline) */
  gap: number;
}
export interface TextLayout {
  lines: LaidLine[];
  width: number;
  lineHeight: number;
  height: number;
  capHeight: number;
  px: number;
  letterSpacing: number;
  /** value for ctx.font that the lines were measured with */
  font: string;
}

/**
 * What only the server canvas needs to draw text like the browser. Its glyphs come out a
 * little lighter than Chrome's on macOS, and it loses some multi-part emoji at small sizes,
 * so those are drawn from a large rendering.
 */
export interface ServerText {
  createCanvas(width: number, height: number): { getContext(type: '2d'): unknown };
  /** width in output pixels of a line drawn around each glyph in its own colour */
  embolden: number;
}
let server: ServerText | null = null;
export function setServerText(s: ServerText | null) {
  server = s;
}

// ---------------------------------------------------------------- line breaking

/** scripts that are written without spaces between words and break between characters */
const CJK = /[\u2e80-\u2fff\u3000-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3ffff}]/u;
/** scripts without spaces that need a dictionary to find the words: Thai, Lao, Myanmar, Khmer */
const DICTIONARY = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff]/;
/** punctuation and small kana that must not begin a line */
const NO_START = /^[!%),.:;?\]}¢°·»’”‰′″℃、。々〉》」』】〕〗〙〟ぁぃぅぇぉっゃゅょゎ゛゜ゝゞァィゥェォッャュョヮヵヶ・ーヽヾ！％），．：；？］｝｡｣､･ｧｨｩｪｫｬｭｮｯｰﾞﾟ‐…‥〜～]/;
/** brackets and signs that must not end a line */
const NO_END = /[$([{£¥‘“〈《「『【〔〖〘〝＄（［｛｢￡￥«]$/;
/** where a long address or file name may be cut */
const SOFT_BREAK = /[/\-._?&=#,;:\\+|]$/;

let graphemeSegmenter: Intl.Segmenter | null = null;
function graphemes(text: string): string[] {
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return [...graphemeSegmenter.segment(text)].map((s) => s.segment);
}

/** the parts of a word between which a line may be broken */
function breakable(word: string): string[] {
  const dictionary = DICTIONARY.test(word);
  if (!dictionary && !CJK.test(word)) return [word];
  const starts = new Set<number>();
  if (dictionary) {
    for (const s of new Intl.Segmenter('th', { granularity: 'word' }).segment(word)) if (s.isWordLike) starts.add(s.index);
  }
  const out: string[] = [];
  let piece = '', prev = '', at = 0;
  for (const c of graphemes(word)) {
    const allowed = piece !== '' && !NO_START.test(c) && !NO_END.test(prev) && (CJK.test(c) || CJK.test(prev) || starts.has(at));
    if (allowed) { out.push(piece); piece = ''; }
    piece += c;
    prev = c;
    at += c.length;
  }
  if (piece) out.push(piece);
  return out;
}

/** the pieces of a very long address or file name, broken after its punctuation */
function softParts(piece: string): string[] {
  const chars = graphemes(piece);
  const out: string[] = [];
  let part = '';
  for (let i = 0; i < chars.length; i++) {
    part += chars[i];
    // (not inside a number such as 3.14 or 1,000,000)
    if (i + 1 < chars.length && SOFT_BREAK.test(chars[i]) && !(/\d/.test(chars[i - 1] ?? '') && /\d/.test(chars[i + 1]))) {
      out.push(part);
      part = '';
    }
  }
  if (part) out.push(part);
  return out;
}

/** cuts a part that is wider than the whole line even at the smallest size */
function cut(piece: string, width: (s: string) => number, maxWidth: number): string[] {
  const out: string[] = [];
  let line: string[] = [];
  for (const c of graphemes(piece)) {
    if (line.length && width(line.join('') + c) > maxWidth) {
      let n = line.length;
      while (n > line.length / 2 && !SOFT_BREAK.test(line[n - 1])) n--;
      if (!SOFT_BREAK.test(line[n - 1])) n = line.length;
      out.push(line.slice(0, n).join(''));
      line = line.slice(n);
    }
    line.push(c);
  }
  if (line.length) out.push(line.join(''));
  return out;
}

/** joins caption words: a space, but nothing between two Chinese or Japanese ones */
export function joinWords(words: string[]): string {
  return words.reduce((all, w, i) => {
    if (!i) return w;
    const tight = CJK.test(words[i - 1].slice(-1)) && CJK.test(w.charAt(0));
    return all + (tight ? '\u200b' : ' ') + w;
  }, '');
}

// ---------------------------------------------------------------- direction

const RTL_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** direction of the first letter */
function isRtl(text: string): boolean {
  const first = /\p{L}/u.exec(text);
  return !!first && RTL_CHAR.test(first[0]);
}

// ---------------------------------------------------------------- emoji

const PICTURE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;
/** emoji are inspected and, on the server, rendered at the size of the largest bitmaps */
const EMOJI_PX = 160;
const EMOJI_ONLY = `${EMOJI_PX}px "Apple Color Emoji"`;

interface Glyph {
  /** advance at EMOJI_PX */
  width: number;
  /** ascent and descent of the glyph at EMOJI_PX */
  ascent: number;
  descent: number;
}
const glyphs = new Map<string, Glyph | null>();

/** metrics of a cluster that the colour emoji font draws, or null for ordinary text */
function emojiGlyph(ctx: Ctx, cluster: string): Glyph | null {
  if (!PICTURE.test(cluster)) return null;
  const font = ctx.font.replace(/[\d.]+px/, `${EMOJI_PX}px`);
  const key = `${font}\n${cluster}`;
  let known = glyphs.get(key);
  if (known === undefined) {
    ctx.save();
    (ctx as any).letterSpacing = '0px';
    ctx.font = font;
    const a = ctx.measureText(cluster);
    ctx.font = EMOJI_ONLY;
    const b = ctx.measureText(cluster);
    ctx.restore();
    const same = Math.abs(a.width - b.width) < 1 && Math.abs(a.actualBoundingBoxAscent - b.actualBoundingBoxAscent) < 2 && Math.abs(a.actualBoundingBoxDescent - b.actualBoundingBoxDescent) < 2;
    known = same ? { width: b.width, ascent: b.actualBoundingBoxAscent, descent: b.actualBoundingBoxDescent } : null;
    glyphs.set(key, known);
  }
  return known;
}

interface Segment {
  text: string;
  glyph: Glyph | null;
}

/** splits a string into stretches of ordinary text and single emoji */
function segments(ctx: Ctx, text: string): Segment[] {
  if (!PICTURE.test(text)) return [{ text, glyph: null }];
  const out: Segment[] = [];
  for (const c of graphemes(text)) {
    const glyph = emojiGlyph(ctx, c);
    const last = out[out.length - 1];
    if (!glyph && last && !last.glyph) last.text += c;
    else out.push({ text: c, glyph });
  }
  return out;
}

function segmentWidth(ctx: Ctx, s: Segment, px: number, letterSpacing: number): number {
  // an emoji is exactly as wide as the text is high; asking the server canvas is not reliable
  return s.glyph && px >= 24 ? px + letterSpacing : ctx.measureText(s.text).width;
}

function textWidth(ctx: Ctx, text: string, px: number, letterSpacing: number): number {
  if (!PICTURE.test(text)) return ctx.measureText(text).width;
  return segments(ctx, text).reduce((n, s) => n + segmentWidth(ctx, s, px, letterSpacing), 0);
}

const bitmaps = new Map<string, any>();

/** an emoji on its own baseline, at the height Chrome sets it in both renderers */
function drawEmoji(ctx: Ctx, cluster: string, glyph: Glyph, x: number, y: number, px: number) {
  const k = px / EMOJI_PX;
  const top = y - 0.375 * px - ((glyph.descent - glyph.ascent) / 2) * k;
  if (!server) {
    ctx.fillText(cluster, x, top);
    return;
  }
  const margin = EMOJI_PX / 4;
  let bitmap = bitmaps.get(cluster);
  if (!bitmap) {
    bitmap = server.createCanvas(Math.ceil(glyph.width + margin * 2), EMOJI_PX + margin * 2);
    const b = bitmap.getContext('2d') as Ctx;
    b.font = EMOJI_ONLY;
    b.fillText(cluster, margin, margin + EMOJI_PX);
    if (bitmaps.size >= 200) bitmaps.clear();
    bitmaps.set(cluster, bitmap);
  }
  // a sequence the server cannot join comes out as two pictures: they share the one place
  const squeeze = glyph.width > EMOJI_PX * 1.5 ? EMOJI_PX / glyph.width : 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, x - margin * k * squeeze, top - (margin + EMOJI_PX) * k, bitmap.width * k * squeeze, bitmap.height * k);
}

// ---------------------------------------------------------------- layout

function prepare(ctx: Ctx, style: TextStyle, px: number, font: string) {
  ctx.font = font;
  (ctx as any).letterSpacing = `${(style.letterSpacing ?? 0) * px}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
}

interface Part {
  text: string;
  join: '' | ' ';
  /** which word of the block this is a part of; -1 for the space between two spaces */
  index: number;
}

/** where the words of a line start; in a right to left line the first word is rightmost */
function placeWords(line: Part[], rtl: boolean, width: (s: string) => number): LaidWord[] {
  const words: (LaidWord & { from: number })[] = [];
  let prefix = '';
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    const join = i ? p.join : '';
    const last = words[words.length - 1];
    if (p.index >= 0) {
      if (last && last.index === p.index) {
        last.text += join + p.text;
        last.width = width(last.text);
      } else {
        const from = width(prefix + join);
        words.push({ text: p.text, x: from, from, width: width(p.text), index: p.index });
      }
    }
    prefix += join + p.text;
  }
  if (rtl) {
    const total = width(prefix);
    // runs of left to right words keep their own order
    let latin = false;
    const ltr = words.map((w) => (latin = RTL_CHAR.test(w.text) ? false : /\p{L}/u.test(w.text) || (latin && /\p{N}/u.test(w.text))));
    for (let i = 0; i < words.length; ) {
      let j = i;
      while (ltr[i] && ltr[j + 1]) j++;
      const left = total - (words[j].from + words[j].width);
      for (let k = i; k <= j; k++) words[k].x = left + (words[k].from - words[i].from);
      i = j + 1;
    }
  }
  return words.map(({ text, x, width: w, index }) => ({ text, x, width: w, index }));
}

/**
 * Lines of at most `maxWidth`. A word is never cut in two: where the longest one does not
 * fit, the whole block is set smaller (the size used is `px` of the result).
 */
export function layoutText(ctx: Ctx, text: string, style: TextStyle, px: number, maxWidth: number): TextLayout {
  ctx.save();
  const src = style.uppercase ? text.toUpperCase() : text;
  // a line of exactly the allowed width must not wrap on one canvas only, by a rounding error
  const limit = maxWidth * 1.0005 + 0.5;
  // paragraphs of words, each word in the parts between which a line may be broken
  let wordIndex = 0;
  const paragraphs = src.replace(/\r/g, '').split('\n').map((para) => ({
    rtl: isRtl(para),
    words: para.split(' ').flatMap((token, i) => token.split('\u200b').map((word, j) => (
      { index: word === '' ? -1 : wordIndex++, join: (i && !j ? ' ' : '') as Part['join'], pieces: breakable(word) }
    ))),
  }));

  let size = px;
  let font = '';
  let spacing = 0;
  const width = (s: string) => textWidth(ctx, s, size, spacing);
  const setSize = (next: number) => {
    size = next;
    font = fontString(style.font, size, src);
    spacing = (style.letterSpacing ?? 0) * size;
    prepare(ctx, style, size, font);
  };
  const widest = () => {
    let most = 0;
    for (const p of paragraphs) {
      ctx.direction = p.rtl ? 'rtl' : 'ltr';
      for (const w of p.words) for (const piece of w.pieces) most = Math.max(most, width(piece));
    }
    return most;
  };
  setSize(px);
  let longest = widest();
  // only an address or a run of nonsense is so long: that may break at its punctuation
  if (longest > limit * 1.8) {
    for (const p of paragraphs) for (const w of p.words) w.pieces = w.pieces.flatMap((piece) => (width(piece) > limit * 1.8 ? softParts(piece) : [piece]));
    longest = widest();
  }
  // below this nobody could read it
  const smallest = Math.min(px, maxWidth / 50);
  for (let tries = 0; tries < 3 && longest > limit && size > smallest; tries++) {
    setSize(Math.max(smallest, Math.floor(size * (maxWidth / longest) * 100) / 100));
    longest = widest();
  }

  const lines: LaidLine[] = [];
  for (const { rtl, words } of paragraphs) {
    ctx.direction = rtl ? 'rtl' : 'ltr';
    const parts: Part[] = [];
    for (const { index, join, pieces } of words) {
      pieces.flatMap((p) => (width(p) > limit ? cut(p, width, limit) : [p])).forEach((p, k) => {
        parts.push({ text: p, join: k ? '' : join, index });
      });
    }
    let current: Part[] = [];
    let lineText = '';
    const flush = (gap: number) => {
      lines.push({ text: lineText, width: width(lineText), words: placeWords(current, rtl, width), rtl, gap });
      current = [];
      lineText = '';
    };
    for (const p of parts) {
      if (current.length && width(lineText + p.join + p.text) > limit) flush(p.join.length);
      lineText += current.length ? p.join + p.text : p.text;
      current.push(p);
    }
    flush(1);
  }
  ctx.restore();
  // not measured: the server canvas rounds glyph bounds to whole pixels
  const capHeight = fontDef(style.font).cap * size;
  const lineHeight = size * (style.lineHeight ?? 1.2);
  return {
    lines,
    width: Math.max(0, ...lines.map((l) => l.width)),
    lineHeight,
    height: lineHeight * lines.length,
    capHeight,
    px: size,
    letterSpacing: spacing,
    font,
  };
}

/** the text size at which the longest word still fits the line, instead of being cut */
export function fitWords(ctx: Ctx, words: string[], style: TextStyle, px: number, maxWidth: number): number {
  ctx.save();
  prepare(ctx, style, px, fontString(style.font, px, words.join(' ')));
  let widest = 0;
  for (const w of words) {
    const word = style.uppercase ? w.toUpperCase() : w;
    if (!CJK.test(word) && !DICTIONARY.test(word)) widest = Math.max(widest, textWidth(ctx, word, px, (style.letterSpacing ?? 0) * px));
  }
  ctx.restore();
  return widest > maxWidth ? Math.floor(px * (maxWidth / widest) * 100) / 100 : px;
}

/** `color` with its own transparency times `alpha`; `fallback` when it is not a colour */
export function rgba(color: string, alpha: number, fallback = '#000000'): string {
  const [r, g, b, a] = readColor(color) ?? readColor(fallback)!;
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a * alpha})`;
}

export interface TextDrawState {
  /** typewriter: number of characters shown */
  visibleChars?: number;
  /** only words up to this index are drawn */
  visibleWords?: number;
  highlightWord?: number;
  highlightColor?: string;
}

/**
 * Draws a laid out block centred on (cx, cy). `deviceScale` is the scale already set on the
 * context: canvas shadows ignore the transform, so it has to be applied to them by hand.
 */
export function drawText(ctx: Ctx, layout: TextLayout, style: TextStyle, color: string, cx: number, cy: number, state: TextDrawState = {}, deviceScale = 1) {
  const { px, lineHeight, letterSpacing } = layout;
  // a colour neither canvas could use, or only one of them, must not differ between the two
  color = cssColor(color, '#ffffff');
  const highlight = state.highlightColor === undefined ? undefined : cssColor(state.highlightColor, '#ffd83d');
  ctx.save();
  prepare(ctx, style, px, layout.font);
  const align = style.align ?? 'center';
  const top = cy - layout.height / 2;
  const left = cx - layout.width / 2;
  const lineX = (l: LaidLine) =>
    align === 'left' ? left : align === 'right' ? left + layout.width - l.width : cx - l.width / 2;
  const baseline = (i: number) => top + i * lineHeight + lineHeight / 2 + layout.capHeight / 2;

  if (style.box && style.box.opacity > 0) {
    const pad = style.box.padding * px;
    ctx.fillStyle = rgba(style.box.color, style.box.opacity);
    layout.lines.forEach((l, i) => {
      if (!l.text.trim()) return;
      ctx.beginPath();
      const h = layout.capHeight + pad * 2;
      const y = baseline(i) - layout.capHeight - pad;
      ctx.roundRect(lineX(l) - pad * 1.35, y, l.width + pad * 2.7, h, Math.min(style.box!.radius * px, h / 2));
      ctx.fill();
    });
  }

  interface Pass { text: string; x: number; y: number; color: string; rtl: boolean }
  let remaining = state.visibleChars ?? Infinity;
  const passes: Pass[] = [];
  layout.lines.forEach((l, i) => {
    const x = lineX(l);
    const y = baseline(i);
    if (state.visibleWords !== undefined) {
      for (const w of l.words) if (w.index <= state.visibleWords) passes.push({ text: w.text, x: x + w.x, y, color, rtl: l.rtl });
    } else {
      const chars = Array.from(l.text);
      const all = remaining >= chars.length;
      const shown = all ? l.text : chars.slice(0, Math.max(0, remaining)).join('');
      remaining -= chars.length + l.gap;
      if (!shown) return;
      // right to left text is typed from the right edge
      ctx.direction = l.rtl ? 'rtl' : 'ltr';
      passes.push({ text: shown, x: l.rtl && !all ? x + l.width - textWidth(ctx, shown, px, letterSpacing) : x, y, color, rtl: l.rtl });
    }
  });
  const highlights: Pass[] = [];
  if (state.highlightWord !== undefined && highlight) {
    layout.lines.forEach((l, i) => {
      for (const w of l.words) if (w.index === state.highlightWord) highlights.push({ text: w.text, x: lineX(l) + w.x, y: baseline(i), color: highlight, rtl: l.rtl });
    });
  }

  // one string: emoji are placed one by one, everything else goes to the canvas as it is
  const put = (p: Pass, how: 'fill' | 'stroke') => {
    ctx.direction = p.rtl ? 'rtl' : 'ltr';
    const parts = segments(ctx, p.text);
    let x = p.x + (p.rtl && parts.length > 1 ? textWidth(ctx, p.text, px, letterSpacing) : 0);
    for (const s of parts) {
      const w = parts.length > 1 ? segmentWidth(ctx, s, px, letterSpacing) : 0;
      if (p.rtl) x -= w;
      if (s.glyph) drawEmoji(ctx, s.text, s.glyph, x, p.y, px);
      else if (how === 'fill') ctx.fillText(s.text, x, p.y);
      else ctx.strokeText(s.text, x, p.y);
      if (!p.rtl) x += w;
    }
  };

  const setShadow = () => {
    const s = style.shadow!;
    ctx.shadowColor = rgba(s.color, s.opacity ?? 0.6);
    ctx.shadowBlur = s.blur * px * deviceScale;
    ctx.shadowOffsetX = s.x * px * deviceScale;
    ctx.shadowOffsetY = s.y * px * deviceScale;
  };
  const clearShadow = () => {
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  };
  // the server canvas draws glyphs a little lighter than the browser does
  const embolden = (p: Pass) => {
    if (!server?.embolden || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(p.color.trim())) return;
    ctx.direction = p.rtl ? 'rtl' : 'ltr';
    ctx.strokeStyle = p.color;
    ctx.lineWidth = server.embolden / deviceScale;
    ctx.lineJoin = 'round';
    if (!PICTURE.test(p.text)) ctx.strokeText(p.text, p.x, p.y);
  };
  const stroke = style.stroke && style.stroke.width > 0 ? style.stroke : null;
  if (stroke) {
    ctx.strokeStyle = cssColor(stroke.color, '#000000');
    ctx.lineWidth = stroke.width * px * 2;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    if (style.shadow) setShadow();
    for (const p of passes) put(p, 'stroke');
    clearShadow();
  } else if (style.shadow) setShadow();
  for (const p of passes) {
    ctx.fillStyle = p.color;
    put(p, 'fill');
  }
  clearShadow();
  for (const p of passes) embolden(p);
  for (const p of highlights) {
    ctx.fillStyle = p.color;
    put(p, 'fill');
    embolden(p);
  }
  ctx.restore();
}

/** room needed around the glyph block for outline, shadow, plate and accents */
export function textPadding(style: TextStyle, px: number): number {
  const s = style.shadow;
  const shadow = s ? s.blur * 1.5 + Math.max(Math.abs(s.x), Math.abs(s.y)) : 0;
  const box = style.box ? style.box.padding * 1.5 : 0;
  return Math.ceil(px * (0.4 + Math.max(style.stroke?.width ?? 0, box, shadow)));
}

/**
 * `px` and `maxWidth` are in project pixels and `scale` maps them to output pixels, so
 * line wrapping is the same at every preview size and in the export.
 */
export function textRaster(
  measure: Ctx,
  text: string,
  style: TextStyle,
  color: string,
  px: number,
  maxWidth: number,
  scale: number,
  state: TextDrawState = {},
): Raster {
  const layout = layoutText(measure, text, style, px, maxWidth);
  const pad = textPadding(style, layout.px);
  // even sizes keep the block on the same spot when the two canvases measure a fraction apart
  const width = 2 * Math.max(1, Math.ceil(((layout.width + pad * 2) * scale) / 2));
  const height = 2 * Math.max(1, Math.ceil(((layout.height + pad * 2) * scale) / 2));
  const { font, align, stroke, shadow, box, letterSpacing, lineHeight, uppercase } = style;
  return {
    // the family too: an uploaded font that was not there yet must not stay the fallback
    key: JSON.stringify([text, font, fontDef(font).family, align, stroke, shadow, box, letterSpacing, lineHeight, uppercase, color, px, maxWidth, scale, state]),
    width,
    height,
    draw(ctx) {
      ctx.save();
      ctx.scale(scale, scale);
      drawText(ctx, layout, style, color, width / 2 / scale, height / 2 / scale, state, scale);
      ctx.restore();
    },
  };
}

export function shapeRaster(shape: Shape, W: number, H: number, progress: number): Raster {
  // none, or a colour both canvases understand
  const paint = (c: string | null | undefined) => (c ? cssColor(c, '#ffffff') : undefined);
  const fillColor = paint(shape.fill), strokeColor = paint(shape.stroke);
  const w = Math.max(1, shape.w * W);
  const h = Math.max(1, shape.h * H);
  const lw = Math.max(0, (shape.strokeWidth ?? (shape.type === 'line' || shape.type === 'arrow' ? 0.008 : 0)) * H);
  const pad = Math.ceil(lw + 2);
  const width = Math.ceil(w + pad * 2);
  const height = Math.ceil(h + pad * 2);
  const prog = shape.type === 'progress' ? Math.round(progress * 1000) / 1000 : 0;
  return {
    key: JSON.stringify([shape.type, width, height, w, h, shape.fill, shape.stroke, lw, shape.radius, prog]),
    width,
    height,
    draw(ctx) {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      const x = -w / 2, y = -h / 2;
      const short = Math.min(w, h);
      const fill = () => {
        if (fillColor) { ctx.fillStyle = fillColor; ctx.fill(); }
        if (strokeColor && lw > 0) { ctx.strokeStyle = strokeColor; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
      };
      ctx.beginPath();
      if (shape.type === 'rect') {
        ctx.roundRect(x, y, w, h, Math.min(short / 2, (shape.radius ?? 0) * short));
        fill();
      } else if (shape.type === 'ellipse') {
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        fill();
      } else if (shape.type === 'triangle') {
        ctx.moveTo(0, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath();
        fill();
      } else if (shape.type === 'star') {
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          const r = i % 2 ? 0.45 : 1;
          const px = Math.cos(a) * (w / 2) * r, py = Math.sin(a) * (h / 2) * r;
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.closePath();
        fill();
      } else if (shape.type === 'line') {
        ctx.moveTo(x, 0); ctx.lineTo(x + w, 0);
        ctx.strokeStyle = strokeColor ?? fillColor ?? '#ffffff';
        ctx.lineWidth = Math.max(1, lw); ctx.lineCap = 'round'; ctx.stroke();
      } else if (shape.type === 'arrow') {
        const head = Math.min(w * 0.4, h);
        const shaft = h * 0.36;
        ctx.moveTo(x, -shaft / 2); ctx.lineTo(x + w - head, -shaft / 2); ctx.lineTo(x + w - head, y);
        ctx.lineTo(x + w, 0); ctx.lineTo(x + w - head, y + h); ctx.lineTo(x + w - head, shaft / 2);
        ctx.lineTo(x, shaft / 2); ctx.closePath();
        fill();
      } else if (shape.type === 'progress') {
        const r = Math.min(short / 2, (shape.radius ?? 0.5) * short);
        ctx.roundRect(x, y, w, h, r);
        ctx.fillStyle = strokeColor ?? 'rgba(255,255,255,0.25)';
        ctx.fill();
        ctx.beginPath();
        ctx.rect(x, y, w * prog, h);
        ctx.clip();
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fillStyle = fillColor ?? '#ffffff';
        ctx.fill();
      }
      ctx.restore();
    },
  };
}
