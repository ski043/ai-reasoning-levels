// Text layout and drawing. Glyph outlines come straight from the font files, so line breaks and
// letter positions are computed by this code, identically in the browser and on the server.

import { create, type Font } from 'fontkit';
import { cssColor, parseColor } from './color.ts';
import type { TextSpec } from './evaluate.ts';
import { SUBSETS, fontFile, resolveFace } from './fonts.ts';
import type { TextBitmap, TextRasterizer, TextState } from './renderer.ts';

export interface TextEnvironment {
  createCanvas(width: number, height: number): { getContext(kind: '2d', options?: object): unknown };
  /** Font files that exist. */
  files: Set<string>;
  read(name: string): Promise<Uint8Array>;
  /** When given, fonts are loaded on the spot. */
  readSync?(name: string): Uint8Array;
  /** Called after a font arrived, so the picture can be drawn again. */
  onLoad?(): void;
}

type Ctx = CanvasRenderingContext2D;

interface Glyph {
  font: Font | null; // null: drawn with the system's fonts (emoji, other scripts)
  glyph?: ReturnType<Font['layout']>['glyphs'][number];
  text?: string;
  x: number;
  y: number;
  advance: number;
  char: number;
  word: number;
  /** The run it came from, and which way that run reads; used to order right-to-left lines. */
  unit: number;
  dir: 'ltr' | 'rtl' | 'neutral';
}
interface Token {
  glyphs: Glyph[];
  width: number;
  space: boolean;
}
interface Line {
  glyphs: Glyph[];
  width: number;
}
interface Layout {
  lines: Line[];
  width: number;
  capHeight: number;
  step: number;
  px: number;
}

const FALLBACK_FAMILY = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","PingFang SC","Hiragino Sans",Arial,sans-serif';
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** Drawn as a colour picture even if the chosen font has some glyph for it. */
const COLOUR_EMOJI = /\p{Emoji_Presentation}|\p{Regional_Indicator}|\uFE0F/u;
const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\uFE0F/u;
/** Scripts whose letters change shape or order with their neighbours: each word stays in one piece. */
const JOINED = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Thai}]/u;
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

interface Sprite {
  canvas: unknown;
  /** Centre of what was actually drawn. */
  cx: number;
  cy: number;
}

export class TextEngine implements TextRasterizer {
  private env: TextEnvironment;
  private fonts = new Map<string, Font>();
  private loading = new Map<string, Promise<void>>();
  private bitmaps = new Map<string, TextBitmap>();
  private measureCtx: Ctx | null = null;
  private sprites = new Map<string, Sprite | null>();

  constructor(env: TextEnvironment) {
    this.env = env;
  }

  private load(name: string): Promise<void> {
    let p = this.loading.get(name);
    if (!p) {
      p = this.env.read(name).then((data) => {
        this.fonts.set(name, create(data as unknown as Buffer) as Font);
        this.bitmaps.clear();
        this.env.onLoad?.();
      });
      this.loading.set(name, p);
      p.catch(() => this.loading.delete(name));
    }
    return p;
  }

  private font(name: string): Font | null | undefined {
    if (!this.env.files.has(name)) return null;
    let f = this.fonts.get(name);
    if (f) return f;
    if (this.env.readSync) {
      f = create(this.env.readSync(name) as unknown as Buffer) as Font;
      this.fonts.set(name, f);
      return f;
    }
    void this.load(name);
    return undefined; // still loading
  }

  /** The faces needed for a piece of text, or null while one is loading. */
  private faces(spec: TextSpec, text: string): Font[] | null {
    const face = resolveFace(spec.font, spec.weight, spec.italic);
    const first = this.font(fontFile(face.id, 'latin', face.weight, face.italic));
    if (first === undefined) return null;
    const list: Font[] = first ? [first] : [];
    const missing = [...text].some((ch) => {
      const cp = ch.codePointAt(0)!;
      return cp > 0x7f && !(first && first.hasGlyphForCodePoint(cp));
    });
    if (missing) {
      let pending = false;
      for (const subset of SUBSETS.slice(1)) {
        const f = this.font(fontFile(face.id, subset, face.weight, face.italic));
        if (f === undefined) pending = true;
        else if (f) list.push(f);
      }
      if (pending) return null;
    }
    return list;
  }

  /** Make sure every face a text needs is in memory. */
  async prepare(specs: TextSpec[]): Promise<void> {
    for (let pass = 0; pass < 2; pass++) {
      for (const spec of specs) this.faces(spec, spec.uppercase ? spec.text.toUpperCase() : spec.text);
      await Promise.all(this.loading.values());
    }
  }

  private context(): Ctx {
    this.measureCtx ??= this.env.createCanvas(8, 8).getContext('2d') as Ctx;
    return this.measureCtx;
  }

  private shape(text: string, fonts: Font[], px: number, spacing: number, counter: { char: number; word: number; unit: number }): Token {
    const glyphs: Glyph[] = [];
    let x = 0;
    const runs: { font: Font | null; text: string }[] = [];
    for (const { segment } of segmenter.segment(text)) {
      const cp = segment.codePointAt(0)!;
      const font = COLOUR_EMOJI.test(segment) ? null : (fonts.find((f) => f.hasGlyphForCodePoint(cp)) ?? null);
      const last = runs[runs.length - 1];
      if (font && last && last.font === font) last.text += segment;
      else if (!font && last && !last.font && JOINED.test(segment) && JOINED.test(last.text)) last.text += segment;
      else runs.push({ font, text: segment });
    }
    for (const run of runs) {
      const unit = ++counter.unit;
      const dir = RIGHT_TO_LEFT.test(run.text) ? ('rtl' as const) : /[\p{L}\p{N}]/u.test(run.text) ? ('ltr' as const) : ('neutral' as const);
      if (run.font) {
        const scale = px / run.font.unitsPerEm;
        const shaped = run.font.layout(run.text);
        shaped.glyphs.forEach((glyph, i) => {
          const pos = shaped.positions[i]!;
          const advance = pos.xAdvance * scale + spacing;
          glyphs.push({
            font: run.font,
            glyph,
            x: x + pos.xOffset * scale,
            y: -pos.yOffset * scale,
            advance,
            char: counter.char,
            word: counter.word,
            unit,
            dir,
          });
          counter.char += Math.max(1, glyph.codePoints?.length ?? 1);
          x += advance;
        });
      } else {
        const ctx = this.context();
        ctx.font = `${px}px ${FALLBACK_FAMILY}`;
        // Browser and server measure system fonts a fraction apart: snap, so lines lay out the same.
        const advance = (Math.round((ctx.measureText(run.text).width / px) * 32) / 32) * px + spacing;
        glyphs.push({ font: null, text: run.text, x, y: 0, advance, char: counter.char, word: counter.word, unit, dir });
        counter.char += [...run.text].length;
        x += advance;
      }
    }
    return { glyphs, width: x, space: /^\s+$/.test(text) };
  }

  private layout(spec: TextSpec, canvasW: number, scale: number): Layout | null {
    const text = (spec.uppercase ? spec.text.toUpperCase() : spec.text).replace(/\r/g, '').replace(/\t/g, '    ');
    const fonts = this.faces(spec, text);
    if (!fonts) return null;
    const px = spec.px * scale;
    const spacing = (spec.letterSpacing ?? 0) * px;
    const maxWidth = Math.max(px, (spec.maxWidth ?? 0.92) * canvasW * scale);
    const lines: Line[] = [];
    const counter = { char: 0, word: 0, unit: 0 };
    for (const paragraph of text.split('\n')) {
      let line: Line = { glyphs: [], width: 0 };
      let pendingSpace: Token | null = null;
      const firstLine = lines.length;
      const push = (token: Token, offset: number) => {
        for (const g of token.glyphs) line.glyphs.push({ ...g, x: g.x + offset });
        line.width = offset + token.width;
      };
      for (const part of paragraph.split(/(\s+)/)) {
        if (!part) continue;
        const token = this.shape(part, fonts, px, spacing, counter);
        if (token.space) {
          pendingSpace = token;
          continue;
        }
        counter.word++;
        const gap = pendingSpace?.width ?? 0;
        if (line.glyphs.length && line.width + gap + token.width > maxWidth + 0.5) {
          lines.push(line);
          line = { glyphs: [], width: 0 };
          push(token, 0);
        } else {
          if (pendingSpace) push(pendingSpace, line.width);
          push(token, line.width);
        }
        pendingSpace = null;
        // A word wider than the line is broken between letters.
        while (line.width > maxWidth + 0.5 && line.glyphs.length > 1) {
          let cut = line.glyphs.findIndex((g) => g.x + g.advance > maxWidth);
          if (cut < 1) cut = 1;
          const rest = line.glyphs.slice(cut);
          const shift = rest[0]!.x;
          const head = line.glyphs.slice(0, cut);
          lines.push({ glyphs: head, width: shift });
          line = { glyphs: rest.map((g) => ({ ...g, x: g.x - shift })), width: line.width - shift };
        }
      }
      lines.push(line);
      if (rightToLeft(paragraph)) for (const l of lines.slice(firstLine)) mirrorLine(l);
    }
    for (const l of lines) if (l.glyphs.length) l.width -= spacing;
    const primary = fonts[0];
    const capHeight = primary?.capHeight ? (primary.capHeight / primary.unitsPerEm) * px : px * 0.72;
    return {
      lines,
      width: Math.max(1, ...lines.map((l) => l.width)),
      capHeight,
      step: px * (spec.lineHeight ?? 1.2),
      px,
    };
  }

  /** Size of the text block (with its background) in project pixels, for selection boxes. */
  measure(spec: TextSpec, canvasW: number): { width: number; height: number } | null {
    const l = this.layout(spec, canvasW, 1);
    if (!l) return null;
    const bg = spec.background;
    const padX = bg ? bg.padding * l.px * 1.4 : 0;
    const padY = bg ? bg.padding * l.px : 0;
    return {
      width: l.width + padX * 2,
      height: (l.lines.length - 1) * l.step + l.capHeight + l.px * 0.3 + padY * 2,
    };
  }

  rasterize(spec: TextSpec, canvasW: number, scale: number, state: TextState): TextBitmap | null {
    const key = JSON.stringify([spec, canvasW, Math.round(scale * 1e5), state.revealChars, state.revealWords, state.highlightWord]);
    const hit = this.bitmaps.get(key);
    if (hit) {
      this.bitmaps.delete(key);
      this.bitmaps.set(key, hit);
      return hit;
    }
    const l = this.layout(spec, canvasW, scale);
    if (!l) return null;
    const bitmap = this.draw(spec, l, state, key);
    this.bitmaps.set(key, bitmap);
    if (this.bitmaps.size > 48) this.bitmaps.delete(this.bitmaps.keys().next().value!);
    return bitmap;
  }

  private sprite(text: string, px: number, color: string): Sprite | null {
    const key = `${text}|${px.toFixed(2)}|${color}`;
    let sprite = this.sprites.get(key);
    if (sprite !== undefined) return sprite;
    const size = Math.min(4096, Math.ceil(px * 2.4));
    const canvas = this.env.createCanvas(size, size);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx;
    ctx.font = `${px}px ${FALLBACK_FAMILY}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.fillText(text, px * 0.5, px * 1.6);
    const data = ctx.getImageData(0, 0, size, size).data;
    let left = size;
    let right = -1;
    let top = size;
    let bottom = -1;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (data[(y * size + x) * 4 + 3]! < 32) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
    sprite = right < 0 ? null : { canvas, cx: (left + right + 1) / 2, cy: (top + bottom + 1) / 2 };
    this.sprites.set(key, sprite);
    if (this.sprites.size > 64) this.sprites.delete(this.sprites.keys().next().value!);
    return sprite;
  }

  /**
   * Text in a system font, drawn oversized and scaled down. At its real size Chrome thickens it
   * noticeably compared with the server's rasteriser; scaled down the two nearly agree.
   */
  private systemText(target: Ctx, text: string, px: number, color: string, x: number, baseline: number): void {
    const measure = this.context();
    measure.font = `${px}px ${FALLBACK_FAMILY}`;
    const k = px <= 200 ? 4 : px <= 400 ? 2 : 1;
    const pad = Math.ceil(px * 0.5);
    const ascent = Math.ceil(px * 1.4);
    const width = Math.ceil(measure.measureText(text).width) + pad * 2;
    const height = ascent + Math.ceil(px * 0.6);
    const canvas = this.env.createCanvas(width * k, height * k);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx;
    ctx.font = `${px * k}px ${FALLBACK_FAMILY}`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.direction = RIGHT_TO_LEFT.test(text) ? 'rtl' : 'ltr';
    ctx.fillStyle = color;
    ctx.fillText(text, pad * k, ascent * k);
    target.imageSmoothingQuality = 'high';
    target.drawImage(canvas as unknown as CanvasImageSource, x - pad, baseline - ascent, width, height);
  }

  private draw(spec: TextSpec, l: Layout, state: TextState, key: string): TextBitmap {
    const { px, capHeight, step } = l;
    const face = resolveFace(spec.font, spec.weight, spec.italic);
    const stroke = spec.stroke && spec.stroke.width > 0 ? spec.stroke.width * px : 0;
    const shadow = spec.shadow;
    const bg = spec.background && spec.background.opacity > 0 ? spec.background : null;
    const padX = bg ? bg.padding * px * 1.4 : 0;
    const padY = bg ? bg.padding * px : 0;
    const shadowReach = shadow ? (shadow.blur * 1.5 + Math.max(Math.abs(shadow.x), Math.abs(shadow.y))) * px : 0;
    const margin = Math.ceil(px * 0.28 + stroke + shadowReach + 2);
    // Vertical centre: between the top of the capitals of the first line and the last baseline.
    const top = -capHeight;
    const bottom = (l.lines.length - 1) * step;
    const mid = (top + bottom) / 2;
    const halfH = (bottom - top) / 2 + Math.max(padY, px * 0.3);
    const width = Math.min(8192, Math.ceil(l.width + 2 * (margin + padX)));
    const height = Math.min(8192, Math.ceil(2 * halfH + 2 * margin));
    const canvas = this.env.createCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx;
    const ax = width / 2;
    const ay = height / 2;
    const originY = ay - mid; // baseline of the first line
    const align = spec.align ?? 'center';
    const lineX = (line: Line) =>
      align === 'left' ? ax - l.width / 2 : align === 'right' ? ax + l.width / 2 - line.width : ax - line.width / 2;

    if (bg) {
      ctx.fillStyle = cssColor(parseColor(bg.color, [0, 0, 0, 1]), bg.opacity);
      const radius = bg.radius * px;
      const box = (x: number, y: number, w: number, h: number) => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2));
        ctx.fill();
      };
      if (bg.perLine) {
        l.lines.forEach((line, i) => {
          if (line.glyphs.length) box(lineX(line) - padX, originY + i * step - capHeight - padY, line.width + padX * 2, capHeight + padY * 2);
        });
      } else {
        box(ax - l.width / 2 - padX, originY + top - padY, l.width + padX * 2, bottom - top + padY * 2);
      }
    }

    const visible = (g: Glyph) =>
      (state.revealChars === undefined || g.char < state.revealChars) &&
      (state.revealWords === undefined || g.word <= state.revealWords);
    const lit = (g: Glyph) => state.highlightWord !== undefined && g.word - 1 === state.highlightWord;

    const slant = face.slant ? -0.21 : 0;
    const outline = (pick: (g: Glyph) => boolean) => {
      ctx.beginPath();
      l.lines.forEach((line, i) => {
        const base = originY + i * step;
        const startX = lineX(line);
        for (const g of line.glyphs) {
          if (!g.font || !visible(g) || !pick(g)) continue;
          const s = px / g.font.unitsPerEm;
          const gx = startX + g.x;
          const gy = base + g.y;
          const X = (x: number, y: number) => gx + x * s + slant * -y * s;
          const Y = (y: number) => gy - y * s;
          for (const c of g.glyph!.path.commands) {
            const a = c.args as number[];
            if (c.command === 'moveTo') ctx.moveTo(X(a[0]!, a[1]!), Y(a[1]!));
            else if (c.command === 'lineTo') ctx.lineTo(X(a[0]!, a[1]!), Y(a[1]!));
            else if (c.command === 'quadraticCurveTo') ctx.quadraticCurveTo(X(a[0]!, a[1]!), Y(a[1]!), X(a[2]!, a[3]!), Y(a[3]!));
            else if (c.command === 'bezierCurveTo')
              ctx.bezierCurveTo(X(a[0]!, a[1]!), Y(a[1]!), X(a[2]!, a[3]!), Y(a[3]!), X(a[4]!, a[5]!), Y(a[5]!));
            else ctx.closePath();
          }
        }
      });
    };

    const color = cssColor(parseColor(spec.color));
    const applyShadow = () => {
      if (!shadow) return;
      ctx.shadowColor = cssColor(parseColor(shadow.color, [0, 0, 0, 0.6]));
      ctx.shadowBlur = shadow.blur * px;
      ctx.shadowOffsetX = shadow.x * px;
      ctx.shadowOffsetY = shadow.y * px;
    };
    const clearShadow = () => {
      ctx.shadowColor = 'rgba(0,0,0,0)';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    };
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    outline(() => true);
    applyShadow();
    const bold = face.embolden ? px * 0.035 : 0;
    if (stroke) {
      ctx.strokeStyle = cssColor(parseColor(spec.stroke!.color, [0, 0, 0, 1]));
      ctx.lineWidth = stroke * 2 + bold;
      ctx.stroke();
      clearShadow();
    }
    ctx.fillStyle = color;
    ctx.fill();
    clearShadow();
    if (bold) {
      ctx.strokeStyle = color;
      ctx.lineWidth = bold;
      ctx.stroke();
    }
    if (state.highlightWord !== undefined) {
      const hi = cssColor(parseColor(spec.highlightColor, [1, 0.82, 0.25, 1]));
      outline(lit);
      ctx.fillStyle = hi;
      ctx.fill();
      if (bold) {
        ctx.strokeStyle = hi;
        ctx.lineWidth = bold;
        ctx.stroke();
      }
    }

    // Emoji and scripts the chosen font does not have.
    l.lines.forEach((line, i) => {
      for (const g of line.glyphs) {
        if (g.font || !visible(g)) continue;
        const fill = lit(g) ? cssColor(parseColor(spec.highlightColor)) : color;
        const sprite = PICTURE.test(g.text!) ? this.sprite(g.text!, px, fill) : null;
        applyShadow();
        if (sprite) {
          // Placed by its drawn shape: browsers and the server disagree about emoji baselines.
          const x = Math.round(lineX(line) + g.x + g.advance / 2 - sprite.cx);
          const y = Math.round(originY + i * step - px * 0.36 - sprite.cy);
          ctx.drawImage(sprite.canvas as CanvasImageSource, x, y);
        } else {
          this.systemText(ctx, g.text!, px, fill, lineX(line) + g.x, originY + i * step);
        }
        clearShadow();
      }
    });

    const data = ctx.getImageData(0, 0, width, height).data;
    return { key, width, height, data, ax, ay };
  }
}

/** A paragraph reads right to left if its first letter does. */
function rightToLeft(paragraph: string): boolean {
  const first = /\p{L}/u.exec(paragraph)?.[0];
  return !!first && RIGHT_TO_LEFT.test(first);
}

/**
 * Puts a right-to-left line in visual order: the pieces are mirrored, but the letters inside a
 * piece, and stretches of left-to-right words, keep their own order.
 */
function mirrorLine(line: Line): void {
  const units: { from: number; to: number; dir: Glyph['dir']; glyphs: Glyph[] }[] = [];
  let last = -1;
  for (const g of line.glyphs) {
    if (g.unit !== last) units.push({ from: g.x, to: g.x + g.advance, dir: g.dir, glyphs: [] });
    last = g.unit;
    const u = units[units.length - 1]!;
    u.to = Math.max(u.to, g.x + g.advance);
    u.glyphs.push(g);
  }
  for (let i = 0; i < units.length; ) {
    let end = i;
    if (units[i]!.dir === 'ltr') {
      for (let j = i + 1; j < units.length && units[j]!.dir !== 'rtl'; j++) if (units[j]!.dir === 'ltr') end = j;
    }
    const from = units[i]!.from;
    const to = units[end]!.to;
    for (; i <= end; i++) for (const g of units[i]!.glyphs) g.x = line.width - to + (g.x - from);
  }
}
