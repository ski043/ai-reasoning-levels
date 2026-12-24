import type { Canvas, CanvasKit, Font, Paint, TypefaceFontProvider } from 'canvaskit-wasm';
import { hexOf } from '../model/colors.ts';
import type { AnimationUnit, CaptionStyle, TextStyle, Title } from '../model/types.ts';
import { closestWeight, FALLBACKS, fallbacksFor, fontFamily, fontFilesFor, isRtl } from './fonts.ts';

/**
 * Lays out and draws text with Skia. The browser and the server run the same
 * WebAssembly file with the same fonts, so letters land on the same spot.
 *
 * Everything is measured for a picture that is 1080 units high and only scaled
 * while drawing. Lines therefore break at the same word at every resolution.
 */
export const UNITS = 1080;

export interface TextJob {
  text: string;
  style: TextStyle;
  /** Text size and wrap width in units. */
  size: number;
  wrap: number | null;
  color: string;
  /** What can be moved on its own. */
  by: AnimationUnit;
  /** Second set of letters in this colour, for the word being spoken. */
  activeColor?: string;
}

export interface Sprite {
  layer: 'box' | 'back' | 'face' | 'active' | 'all';
  unit: number;
  word: number;
  /** Place in the image, in pixels. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Centre and size in units, relative to the centre of the text. */
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface TextUnit {
  word: number;
  line: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface TextImage {
  pixels: Uint8Array;
  width: number;
  height: number;
  /** Size of the whole text in units, without shadows and outlines. */
  blockWidth: number;
  blockHeight: number;
  units: TextUnit[];
  words: TextUnit[];
  sprites: Sprite[];
}

interface Glyph {
  id: number;
  x: number;
  y: number;
  run: number;
  unit: number;
  color: boolean;
}

interface Run {
  font: Font;
}

const MAX_IMAGE = 4096;

export function titleJob(title: Title, pictureWidth: number, pictureHeight: number, by: AnimationUnit): TextJob {
  return {
    text: title.text,
    style: title,
    size: title.size * UNITS,
    wrap: title.boxWidth ? title.boxWidth * UNITS * (pictureWidth / pictureHeight) : null,
    color: title.color,
    by,
  };
}

export function captionJob(text: string, style: CaptionStyle, pictureWidth: number, pictureHeight: number): TextJob {
  const active = style.highlight && style.highlight.mode !== 'none' ? style.highlight.color : undefined;
  return {
    text,
    style,
    size: style.size * UNITS,
    wrap: (style.boxWidth ?? 0.84) * UNITS * (pictureWidth / pictureHeight),
    color: style.color,
    by: active ? 'word' : 'block',
    activeColor: active,
  };
}

export function parseColor(color: string | undefined, alpha = 1): [number, number, number, number] {
  const hex = hexOf(color) ?? 'ffffff';
  const n = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16) / 255;
  return [n(0), n(2), n(4), (hex.length === 8 ? n(6) : 1) * alpha];
}

export class TextEngine {
  readonly ck: CanvasKit;
  private provider: TypefaceFontProvider;
  private loadFile: (file: string) => Promise<ArrayBuffer | Uint8Array>;
  private files = new Map<string, 'loading' | 'ready' | 'failed'>();
  private waiting = new Map<string, Promise<void>>();

  constructor(ck: CanvasKit, loadFile: (file: string) => Promise<ArrayBuffer | Uint8Array>) {
    this.ck = ck;
    this.loadFile = loadFile;
    this.provider = ck.TypefaceFontProvider.Make();
  }

  /** True when everything this text needs is loaded. Starts loading if not. */
  isReady(font: string | undefined, text: string): boolean {
    let ready = true;
    for (const file of fontFilesFor(font, text)) {
      const state = this.files.get(file);
      if (state === 'ready' || state === 'failed') continue;
      ready = false;
      if (!state) void this.load(file, nameOf(file, font));
    }
    return ready;
  }

  async ensure(font: string | undefined, text: string): Promise<void> {
    await Promise.all(fontFilesFor(font, text).map((file) => this.load(file, nameOf(file, font))));
  }

  private load(file: string, family: string): Promise<void> {
    const state = this.files.get(file);
    if (state === 'ready' || state === 'failed') return Promise.resolve();
    const pending = this.waiting.get(file);
    if (pending) return pending;
    this.files.set(file, 'loading');
    const job = this.loadFile(file)
      .then((data) => {
        this.provider.registerFont(data instanceof Uint8Array ? data : new Uint8Array(data), family);
        this.files.set(file, 'ready');
      })
      .catch(() => { this.files.set(file, 'failed'); })
      .finally(() => this.waiting.delete(file));
    this.waiting.set(file, job);
    return job;
  }

  /** Draws a text. `scale` is the number of pixels per unit. */
  draw(job: TextJob, scale: number): TextImage | null {
    const { ck } = this;
    const { style } = job;
    const text = (style.upper ? job.text.toLocaleUpperCase() : job.text).replace(/\r\n?/g, '\n');
    if (!text.trim()) return null;
    const family = fontFamily(style.font);
    const weight = closestWeight(family, style.weight);
    const realItalic = family.files.some((f) => f.italic);
    const names = [family.name, ...fallbacksFor(text).map((id) => FALLBACKS[id].name)];
    const tracking = (style.tracking ?? 0) * job.size;
    const paragraphStyle = new ck.ParagraphStyle({
      textStyle: {
        color: ck.WHITE,
        fontFamilies: names,
        fontSize: job.size,
        letterSpacing: tracking,
        fontVariations: [{ axis: 'wght', value: weight }],
        fontStyle: { weight: { value: weight } as never, slant: style.italic && realItalic ? ck.FontSlant.Italic : ck.FontSlant.Upright },
      },
      textAlign: ck.TextAlign.Left,
      textDirection: isRtl(text) ? ck.TextDirection.RTL : ck.TextDirection.LTR,
    });
    const builder = ck.ParagraphBuilder.MakeFromFontProvider(paragraphStyle, this.provider);
    builder.addText(text);
    const paragraph = builder.build();
    paragraph.layout(job.wrap ?? 1e6);
    const shaped = paragraph.getShapedLines();

    const byteToIndex = utf8Offsets(text);
    const segmentOf = segments(text, job.by);
    const pitch = job.size * (style.leading ?? 1.2);
    const runs: Run[] = [];
    const glyphs: Glyph[] = [];
    const lines: { left: number; width: number; baseline: number; from: number; to: number }[] = [];
    let cap = job.size * 0.72;

    shaped.forEach((line, index) => {
      const from = glyphs.length;
      let left = Infinity;
      let right = -Infinity;
      for (const run of line.runs) {
        const font = new ck.Font(run.typeface, run.size);
        font.setSubpixel(true);
        font.setHinting(ck.FontHinting.None);
        font.setEdging(ck.FontEdging.AntiAlias);
        if (run.fakeBold) font.setEmbolden(true);
        if (style.italic && !realItalic) font.setSkewX(-0.21);
        if (runs.length === 0) {
          const h = font.getGlyphIDs('H');
          const bounds = h[0] ? font.getGlyphBounds(h) : null;
          if (bounds && bounds[1] < 0) cap = -bounds[1];
        }
        runs.push({ font });
        for (let i = 0; i < run.glyphs.length; i++) {
          const at = byteToIndex[run.offsets[i]] ?? 0;
          const char = String.fromCodePoint(text.codePointAt(at) ?? 32);
          const x0 = run.positions[i * 2];
          const x1 = run.positions[i * 2 + 2] ?? x0;
          if (/\s/u.test(char)) continue;
          left = Math.min(left, x0, x1);
          right = Math.max(right, x0, x1);
          glyphs.push({ id: run.glyphs[i], x: x0, y: 0, run: runs.length - 1, unit: segmentOf(at, index), color: /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/u.test(char) && char > '\u2122' });
        }
      }
      if (left === Infinity) { left = 0; right = 0; }
      lines.push({ left, width: Math.max(0, right - left - tracking), baseline: 0, from, to: glyphs.length });
    });
    paragraph.delete();
    builder.delete();

    const blockWidth = Math.max(1, ...lines.map((l) => l.width));
    const blockHeight = pitch * lines.length;
    const align = style.align ?? 'center';
    lines.forEach((line, i) => {
      const centre = (i - (lines.length - 1) / 2) * pitch;
      line.baseline = centre + cap / 2;
      const offset = align === 'left' ? -blockWidth / 2 : align === 'right' ? blockWidth / 2 - line.width : -line.width / 2;
      for (let g = line.from; g < line.to; g++) {
        glyphs[g].x += offset - line.left;
        glyphs[g].y = line.baseline;
      }
      line.left = offset;
    });

    // Boxes of the parts that can move on their own.
    const unitCount = glyphs.reduce((n, g) => Math.max(n, g.unit + 1), 0);
    const advance = (g: Glyph, i: number): number => {
      const next = glyphs[i + 1];
      if (next && next.run === g.run && next.y === g.y && next.x > g.x) return next.x - g.x;
      const widths = runs[g.run].font.getGlyphWidths([g.id]);
      return widths[0] ?? job.size * 0.5;
    };
    const buildUnits = (count: number, idOf: (g: Glyph, i: number) => number): TextUnit[] => {
      const boxes = Array.from({ length: count }, () => ({ x0: Infinity, x1: -Infinity, y: 0, line: 0 }));
      glyphs.forEach((g, i) => {
        const box = boxes[idOf(g, i)];
        if (!box) return;
        box.x0 = Math.min(box.x0, g.x);
        box.x1 = Math.max(box.x1, g.x + advance(g, i));
        box.y = g.y - cap / 2;
        box.line = lines.findIndex((l) => i >= l.from && i < l.to);
      });
      return boxes.map((b, i) => (b.x0 === Infinity
        ? { word: i, line: 0, cx: 0, cy: 0, w: 0, h: 0 }
        : { word: i, line: b.line, cx: (b.x0 + b.x1) / 2, cy: b.y, w: b.x1 - b.x0, h: pitch }));
    };
    const units: TextUnit[] = job.by === 'block'
      ? [{ word: 0, line: 0, cx: 0, cy: 0, w: blockWidth, h: blockHeight }]
      : buildUnits(unitCount, (g) => g.unit);
    if (job.by === 'line') units.forEach((u) => { u.cx = lines[u.line].left + lines[u.line].width / 2; u.w = lines[u.line].width; });

    // Room around the letters for outlines, shadows and overhanging strokes.
    const stroke = (style.stroke?.width ?? 0) * job.size;
    const glow = (style.glow?.size ?? 0) * job.size;
    const shadow = style.shadow;
    const shadowReach = shadow ? Math.max(Math.abs(shadow.x), Math.abs(shadow.y)) * job.size + shadow.blur * job.size * 1.6 : 0;
    const facePad = job.size * 0.34;
    const backPad = facePad + stroke + Math.max(glow * 1.7, shadowReach);
    const hasBack = stroke > 0 || glow > 0 || (!!shadow && shadow.opacity > 0);
    const box = style.box && style.box.opacity > 0 ? style.box : null;

    const wanted: Omit<Sprite, 'sx' | 'sy' | 'sw' | 'sh'>[] = [];
    const cell = (layer: Sprite['layer'], unit: number, u: TextUnit, pad: number) =>
      wanted.push({ layer, unit, word: u.word, cx: u.cx, cy: u.cy, w: u.w + pad * 2, h: u.h + pad * 2 });
    if (job.by === 'block' && !job.activeColor) {
      const pad = Math.max(backPad, box ? Math.max(box.padX, box.padY) * job.size + 2 : 0);
      cell('all', 0, units[0], pad);
    } else {
      if (box) wanted.push({ layer: 'box', unit: -1, word: -1, cx: 0, cy: 0, w: blockWidth + box.padX * job.size * 2 + 4, h: blockHeight + box.padY * job.size * 2 + 4 });
      const shown = units.map((u, i) => [u, i] as const).filter(([u]) => u.w > 0);
      if (hasBack) for (const [u, i] of shown) cell('back', i, u, backPad);
      for (const [u, i] of shown) cell('face', i, u, facePad);
      if (job.activeColor) for (const [u, i] of shown) cell('active', i, u, facePad);
    }
    if (wanted.length === 0) {
      runs.forEach((r) => r.font.delete());
      return null;
    }

    const packed = pack(wanted, scale);
    const surface = ck.MakeSurface(packed.width, packed.height);
    if (!surface) return null;
    const canvas = surface.getCanvas();
    canvas.clear(ck.TRANSPARENT);
    const k = packed.scale;

    const fill = new ck.Paint();
    fill.setAntiAlias(true);
    fill.setColor(ck.Color4f(...parseColor(job.color)));
    if (style.gradient) {
      const angle = (style.gradient.angle * Math.PI) / 180;
      const rx = (Math.abs(Math.cos(angle)) * blockWidth + Math.abs(Math.sin(angle)) * blockHeight) / 2;
      const shader = ck.Shader.MakeLinearGradient(
        [-Math.cos(angle) * rx, -Math.sin(angle) * rx], [Math.cos(angle) * rx, Math.sin(angle) * rx],
        [ck.Color4f(...parseColor(style.gradient.from)), ck.Color4f(...parseColor(style.gradient.to))], null, ck.TileMode.Clamp,
      );
      fill.setShader(shader);
      shader.delete();
    }
    const activeFill = job.activeColor ? new ck.Paint() : null;
    activeFill?.setAntiAlias(true);
    activeFill?.setColor(ck.Color4f(...parseColor(job.activeColor)));
    const outline = new ck.Paint();
    outline.setAntiAlias(true);
    outline.setStyle(ck.PaintStyle.Stroke);
    outline.setStrokeJoin(ck.StrokeJoin.Round);
    outline.setStrokeCap(ck.StrokeCap.Round);
    outline.setStrokeWidth(stroke * 2);
    outline.setColor(ck.Color4f(...parseColor(style.stroke?.color ?? '#000000')));

    const letters = (target: Canvas, unit: number | null, paint: Paint, skipColored: boolean) => {
      for (let r = 0; r < runs.length; r++) {
        const ids: number[] = [];
        const at: number[] = [];
        for (const g of glyphs) {
          if (g.run !== r || (unit !== null && g.unit !== unit) || (skipColored && g.color)) continue;
          ids.push(g.id);
          at.push(g.x, g.y);
        }
        if (ids.length > 0) target.drawGlyphs(ids, at, 0, 0, runs[r].font, paint);
      }
      if (style.underline && !skipColored) {
        const line = Math.max(1, job.size * 0.07);
        for (const l of lines) {
          if (l.width <= 0) continue;
          const u = unit === null || job.by === 'block' ? null : units[unit];
          if (u && lines[u.line] !== l) continue;
          const x0 = u ? u.cx - u.w / 2 : l.left;
          const x1 = u ? u.cx + u.w / 2 : l.left + l.width;
          target.drawRect(ck.LTRBRect(x0, l.baseline + job.size * 0.12, x1, l.baseline + job.size * 0.12 + line), paint);
        }
      }
    };
    const drawBox = (target: Canvas) => {
      if (!box) return;
      const paint = new ck.Paint();
      paint.setAntiAlias(true);
      paint.setColor(ck.Color4f(...parseColor(box.color, box.opacity)));
      const px = box.padX * job.size;
      const py = box.padY * job.size;
      const rects = box.perLine
        ? lines.filter((l) => l.width > 0).map((l) => { const cy = l.baseline - cap / 2; return [l.left - px, cy - pitch / 2 - py * 0.35, l.left + l.width + px, cy + pitch / 2 + py * 0.35]; })
        : [[-blockWidth / 2 - px, -blockHeight / 2 - py, blockWidth / 2 + px, blockHeight / 2 + py]];
      for (const [l, t, r, b] of rects) {
        const radius = Math.min(box.radius * job.size, (r - l) / 2, (b - t) / 2);
        target.drawRRect(ck.RRectXY(ck.LTRBRect(l, t, r, b), radius, radius), paint);
      }
      paint.delete();
    };
    const drawBack = (target: Canvas, unit: number | null) => {
      const silhouette = () => {
        if (stroke > 0) letters(target, unit, outline, true);
        letters(target, unit, fill, false);
      };
      const cast = (dx: number, dy: number, sigma: number, color: [number, number, number, number]) => {
        const paint = new ck.Paint();
        const filter = ck.ImageFilter.MakeDropShadowOnly(dx, dy, sigma, sigma, ck.Color4f(...color), null);
        paint.setImageFilter(filter);
        target.saveLayer(paint);
        silhouette();
        target.restore();
        filter.delete();
        paint.delete();
      };
      if (shadow && shadow.opacity > 0) {
        cast(shadow.x * job.size, shadow.y * job.size, Math.max(0.01, shadow.blur * job.size * 0.5), parseColor(shadow.color, shadow.opacity));
      }
      if (glow > 0 && style.glow) {
        const color = parseColor(style.glow.color);
        cast(0, 0, glow * 0.55, color);
        cast(0, 0, glow * 0.22, color);
      }
      if (stroke > 0) letters(target, unit, outline, true);
    };

    for (const s of packed.sprites) {
      canvas.save();
      canvas.clipRect(ck.XYWHRect(s.sx, s.sy, s.sw, s.sh), ck.ClipOp.Intersect, false);
      canvas.translate(s.sx + s.sw / 2, s.sy + s.sh / 2);
      canvas.scale(k, k);
      canvas.translate(-s.cx, -s.cy);
      if (s.layer === 'all') {
        drawBox(canvas);
        drawBack(canvas, null);
        letters(canvas, null, fill, false);
      } else if (s.layer === 'box') drawBox(canvas);
      else if (s.layer === 'back') drawBack(canvas, s.unit);
      else letters(canvas, s.unit, s.layer === 'active' && activeFill ? activeFill : fill, false);
      canvas.restore();
    }
    const snapshot = surface.makeImageSnapshot();
    const pixels = snapshot.readPixels(0, 0, {
      width: packed.width, height: packed.height, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Premul, colorSpace: ck.ColorSpace.SRGB,
    }) as Uint8Array | null;
    snapshot.delete();
    surface.delete();
    fill.delete();
    activeFill?.delete();
    outline.delete();
    runs.forEach((r) => r.font.delete());
    if (!pixels) return null;
    return {
      pixels, width: packed.width, height: packed.height, blockWidth, blockHeight, units,
      words: units, sprites: packed.sprites,
    };
  }
}

function nameOf(file: string, font: string | undefined): string {
  if (fontFamily(font).files.some((f) => f.file === file)) return fontFamily(font).name;
  return Object.values(FALLBACKS).find((f) => f.file === file)?.name ?? fontFamily(font).name;
}

/** Skia reports UTF-8 positions, JavaScript strings use UTF-16. */
function utf8Offsets(text: string): number[] {
  const map: number[] = [];
  let index = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const bytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    for (let i = 0; i < bytes; i++) map.push(index);
    index += char.length;
  }
  map.push(index);
  return map;
}

/** Numbers letters, words or lines, skipping the space between them. */
function segments(text: string, by: AnimationUnit): (index: number, line: number) => number {
  if (by === 'block') return () => 0;
  if (by === 'line') return (_index, line) => line;
  const ids = new Array<number>(text.length).fill(0);
  let id = -1;
  if (by === 'word') {
    for (const match of text.matchAll(/\S+/g)) {
      id++;
      ids.fill(id, match.index, match.index + match[0].length);
    }
  } else {
    const parts = typeof Intl.Segmenter === 'function'
      ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => ({ at: s.index, text: s.segment }))
      : [...text].map((c, i, all) => ({ at: all.slice(0, i).join('').length, text: c }));
    for (const part of parts) {
      if (!part.text.trim()) continue;
      id++;
      ids.fill(id, part.at, part.at + part.text.length);
    }
  }
  return (index) => ids[index] ?? 0;
}

function pack(wanted: Omit<Sprite, 'sx' | 'sy' | 'sw' | 'sh'>[], scale: number): { sprites: Sprite[]; width: number; height: number; scale: number } {
  for (let k = scale; ; k *= 0.8) {
    const sizes = wanted.map((s) => ({ w: Math.max(2, Math.ceil(s.w * k)), h: Math.max(2, Math.ceil(s.h * k)) }));
    const widest = Math.max(...sizes.map((s) => s.w));
    const area = sizes.reduce((sum, s) => sum + (s.w + 2) * (s.h + 2), 0);
    const rowWidth = Math.min(MAX_IMAGE, Math.max(widest + 2, Math.ceil(Math.sqrt(area) * 1.25)));
    const sprites: Sprite[] = [];
    let x = 1;
    let y = 1;
    let rowHeight = 0;
    let width = 0;
    wanted.forEach((s, i) => {
      const { w, h } = sizes[i];
      if (x + w + 1 > rowWidth && x > 1) {
        x = 1;
        y += rowHeight + 2;
        rowHeight = 0;
      }
      sprites.push({ ...s, sx: x, sy: y, sw: w, sh: h, w: w / k, h: h / k });
      x += w + 2;
      width = Math.max(width, x);
      rowHeight = Math.max(rowHeight, h);
    });
    const height = y + rowHeight + 1;
    if ((width <= MAX_IMAGE && height <= MAX_IMAGE && widest + 2 <= MAX_IMAGE) || k < scale * 0.02) {
      return { sprites, width: Math.max(4, width), height: Math.max(4, height), scale: k };
    }
  }
}
