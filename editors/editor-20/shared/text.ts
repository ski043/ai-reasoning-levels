/** Title and caption drawing with the Canvas 2D API (identical in browser and server). */
import type { Caption, CaptionStyle, Title } from './types.ts';
import { fontDef, fontFamily, nearestWeight } from './fonts.ts';
import { animState, type AnimState } from './anim.ts';
import { clamp, easeValue } from './timeline.ts';
import { parseHex } from './color.ts';

export type Ctx = CanvasRenderingContext2D;

const rgba = (hex: string, a: number) => {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${a})`;
};

export function fontString(fontId: string | undefined, weight: number, italic: boolean, px: number): string {
  const w = nearestWeight(fontDef(fontId), weight);
  return `${w} ${px.toFixed(3)}px "${fontFamily(fontId, w, italic)}", "Apple Color Emoji", sans-serif`;
}

function setupText(ctx: Ctx, t: Title, px: number) {
  ctx.font = fontString(t.font, t.weight ?? 700, !!t.italic, px);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  (ctx as any).letterSpacing = `${((t.letterSpacing ?? 0) * px).toFixed(3)}px`;
  (ctx as any).textRendering = 'geometricPrecision';
}

function wrapLines(ctx: Ctx, text: string, maxWidth: number | null): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (!maxWidth || ctx.measureText(para).width <= maxWidth) { out.push(para); continue; }
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (line.trim() && ctx.measureText(line + word).width > maxWidth) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line += word;
    }
    if (line) out.push(line.trimEnd());
  }
  return out;
}

export interface TextLayout { lines: string[]; widths: number[]; width: number; height: number; lineHeight: number; px: number }

export function layoutTitle(ctx: Ctx, t: Title, W: number, H: number): TextLayout {
  const px = Math.max(1, t.size * H);
  setupText(ctx, t, px);
  const text = t.uppercase ? t.text.toUpperCase() : t.text;
  const lines = wrapLines(ctx, text, t.maxWidth ? t.maxWidth * W : null);
  const widths = lines.map((l) => ctx.measureText(l).width);
  const lineHeight = (t.lineHeight ?? 1.2) * px;
  return { lines, widths, width: Math.max(0, ...widths), height: lineHeight * lines.length, lineHeight, px };
}

/** Draw a title. `scratch` provides an offscreen surface for effects that need one. */
export function drawTitle(
  ctx: Ctx, t: Title, W: number, H: number, local: number, length: number,
  blurred: (draw: (c: Ctx) => void, radius: number) => void,
): void {
  const s: AnimState = animState(t.animIn, t.animOut, local, length);
  const alpha = (t.opacity ?? 1) * s.alpha;
  if (alpha <= 0.001 || !t.text) return;
  if (s.blur > 0.0005) {
    blurred((c) => drawTitleBody(c, t, W, H, s, alpha), s.blur * H);
    return;
  }
  drawTitleBody(ctx, t, W, H, s, alpha);
}

function drawTitleBody(ctx: Ctx, t: Title, W: number, H: number, s: AnimState, alpha: number): void {
  ctx.save();
  const L = layoutTitle(ctx, t, W, H);
  const { px } = L;
  ctx.globalAlpha = alpha;
  ctx.translate((t.x + s.dx) * W, (t.y + s.dy) * H);
  const rot = (t.rotation ?? 0) + s.rotation;
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (s.scale !== 1) ctx.scale(s.scale, s.scale);
  if (s.wipe < 1) {
    ctx.beginPath();
    ctx.rect(-L.width / 2 - px, -L.height / 2 - px, (L.width + 2 * px) * s.wipe, L.height + 2 * px);
    ctx.clip();
  }
  const align = t.align ?? 'center';
  const lineX = (i: number) =>
    align === 'left' ? -L.width / 2 : align === 'right' ? L.width / 2 - L.widths[i]! : -L.widths[i]! / 2;
  const lineY = (i: number) => -L.height / 2 + L.lineHeight * (i + 0.5);

  if (t.box) {
    const pad = t.box.padding * px;
    ctx.fillStyle = rgba(t.box.color, t.box.opacity);
    ctx.beginPath();
    ctx.roundRect(-L.width / 2 - pad, -L.height / 2 - pad * 0.5, L.width + pad * 2, L.height + pad, t.box.radius * px);
    ctx.fill();
  }

  const totalChars = L.lines.reduce((n, l) => n + l.length, 0);
  let chars = Math.floor(totalChars * s.reveal + 1e-6);
  const totalWords = L.lines.reduce((n, l) => n + l.split(/\s+/).filter(Boolean).length, 0);
  let wordIndex = 0;

  L.lines.forEach((line, i) => {
    const x = lineX(i);
    const y = lineY(i) + px * 0.355;
    const paint = (text: string, dx: number) => {
      if (t.shadow) {
        ctx.save();
        ctx.shadowColor = t.shadow.color;
        // Shadow values are in device pixels, so follow the current scale.
        ctx.shadowBlur = t.shadow.blur * px * s.scale;
        ctx.shadowOffsetX = t.shadow.x * px * s.scale;
        ctx.shadowOffsetY = t.shadow.y * px * s.scale;
        ctx.fillStyle = t.stroke ? t.stroke.color : t.color;
        if (t.stroke) {
          ctx.lineWidth = t.stroke.width * px * 2;
          ctx.strokeStyle = t.stroke.color;
          ctx.lineJoin = 'round';
          ctx.strokeText(text, x + dx, y);
        }
        ctx.fillText(text, x + dx, y);
        ctx.restore();
      }
      if (t.stroke && t.stroke.width > 0) {
        ctx.lineWidth = t.stroke.width * px * 2;
        ctx.strokeStyle = t.stroke.color;
        ctx.lineJoin = 'round';
        ctx.strokeText(text, x + dx, y);
      }
      if (t.gradient) {
        const g = ctx.createLinearGradient(0, y - px * 0.8, 0, y + px * 0.15);
        g.addColorStop(0, t.color);
        g.addColorStop(1, t.gradient);
        ctx.fillStyle = g;
      } else ctx.fillStyle = t.color;
      ctx.fillText(text, x + dx, y);
    };
    if (s.words < 1) {
      const parts = line.split(/(\s+)/);
      let prefix = '';
      for (const part of parts) {
        if (part.trim()) {
          const k = clamp(s.words * totalWords - wordIndex, 0, 1);
          wordIndex++;
          if (k > 0) {
            ctx.save();
            ctx.globalAlpha = alpha * k;
            ctx.translate(0, px * 0.3 * (1 - easeValue(k, 'out')));
            paint(part, prefix ? ctx.measureText(prefix).width : 0);
            ctx.restore();
          }
        }
        prefix += part;
      }
    } else if (s.reveal < 1) {
      const shown = line.slice(0, Math.max(0, chars));
      chars -= line.length;
      if (shown) paint(shown, 0);
    } else paint(line, 0);
  });
  ctx.restore();
}

export const CAPTION_PRESETS: Array<{ id: string; label: string; style: CaptionStyle }> = [
  { id: 'classic', label: 'Classic', style: { preset: 'classic', size: 0.047, y: 0.87, color: '#ffffff', highlight: '#ffd83d', font: 'inter', uppercase: false } },
  { id: 'bold', label: 'Bold', style: { preset: 'bold', size: 0.064, y: 0.76, color: '#ffffff', highlight: '#ffe14a', font: 'montserrat', uppercase: true } },
  { id: 'karaoke', label: 'Karaoke', style: { preset: 'karaoke', size: 0.055, y: 0.82, color: '#ffffff', highlight: '#4ef0a0', font: 'poppins', uppercase: false } },
  { id: 'pop', label: 'Pop', style: { preset: 'pop', size: 0.095, y: 0.68, color: '#ffffff', highlight: '#ff5d8f', font: 'anton', uppercase: true } },
  { id: 'boxed', label: 'Highlight box', style: { preset: 'boxed', size: 0.058, y: 0.8, color: '#ffffff', highlight: '#7b4dff', font: 'poppins', uppercase: false } },
  { id: 'soft', label: 'Soft', style: { preset: 'soft', size: 0.045, y: 0.88, color: '#ffffff', highlight: '#ffffff', font: 'inter', uppercase: false } },
];

export const defaultCaptionStyle = () => ({ ...CAPTION_PRESETS[1]!.style });

interface CapWord { text: string; start: number; end: number }

function captionWords(c: Caption): CapWord[] {
  const texts = c.text.split(/\s+/).filter(Boolean);
  if (c.words && c.words.length === texts.length) return texts.map((text, i) => ({ text, start: c.words![i]!.start, end: c.words![i]!.end }));
  // Without exact word times, share the caption's time out by word length.
  const total = texts.reduce((n, w) => n + w.length + 1, 0) || 1;
  let at = c.start;
  return texts.map((text) => {
    const d = ((text.length + 1) / total) * (c.end - c.start);
    const w = { text, start: at, end: at + d };
    at += d;
    return w;
  });
}

export function drawCaption(ctx: Ctx, c: Caption, style: CaptionStyle, W: number, H: number, t: number): void {
  let words = captionWords(c);
  if (!words.length) return;
  if (style.uppercase) words = words.map((w) => ({ ...w, text: w.text.toUpperCase() }));
  let current = 0;
  for (let i = 0; i < words.length; i++) if (t >= words[i]!.start - 1e-6) current = i;
  const px = style.size * H;
  const weight = style.preset === 'soft' ? 600 : style.preset === 'classic' ? 700 : 900;
  ctx.save();
  ctx.font = fontString(style.font, weight, false, px);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  (ctx as any).letterSpacing = '0px';
  (ctx as any).textRendering = 'geometricPrecision';

  if (style.preset === 'pop') {
    const w = words[current]!;
    const k = easeValue((t - w.start) / 0.12, 'back');
    const width = ctx.measureText(w.text).width;
    ctx.translate(W / 2, style.y * H);
    const fit = Math.min(1, (W * 0.9) / width);
    ctx.scale(fit * (0.7 + 0.3 * k), fit * (0.7 + 0.3 * k));
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * 0.16;
    ctx.strokeStyle = '#000000';
    ctx.strokeText(w.text, -width / 2, px * 0.355);
    ctx.fillStyle = current % 3 === 1 ? style.highlight : style.color;
    ctx.fillText(w.text, -width / 2, px * 0.355);
    ctx.restore();
    return;
  }

  // Break into lines no wider than 86% of the picture.
  const space = ctx.measureText(' ').width;
  const lines: Array<{ words: Array<CapWord & { i: number; w: number }>; width: number }> = [{ words: [], width: 0 }];
  words.forEach((word, i) => {
    const w = ctx.measureText(word.text).width;
    let line = lines[lines.length - 1]!;
    if (line.words.length && line.width + space + w > W * 0.86) { line = { words: [], width: 0 }; lines.push(line); }
    line.width += (line.words.length ? space : 0) + w;
    line.words.push({ ...word, i, w });
  });
  const lh = px * 1.28;
  const top = style.y * H - (lh * lines.length) / 2;
  lines.forEach((line, li) => {
    let x = W / 2 - line.width / 2;
    const mid = top + lh * (li + 0.5);
    const base = mid + px * 0.355;
    if (style.preset === 'classic') {
      ctx.fillStyle = 'rgba(0,0,0,0.68)';
      ctx.beginPath();
      ctx.roundRect(x - px * 0.35, mid - lh / 2, line.width + px * 0.7, lh, px * 0.16);
      ctx.fill();
    }
    for (const word of line.words) {
      const active = word.i === current;
      const spoken = word.i <= current;
      ctx.save();
      if (style.preset === 'bold') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = px * 0.18;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(word.text, x, base);
        ctx.fillStyle = active ? style.highlight : style.color;
      } else if (style.preset === 'karaoke') {
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = px * 0.18;
        ctx.fillStyle = spoken ? style.highlight : style.color;
      } else if (style.preset === 'boxed') {
        if (active) {
          ctx.fillStyle = style.highlight;
          ctx.beginPath();
          ctx.roundRect(x - px * 0.14, mid - lh * 0.45, word.w + px * 0.28, lh * 0.9, px * 0.18);
          ctx.fill();
        }
        ctx.shadowColor = 'rgba(0,0,0,0.7)';
        ctx.shadowBlur = px * 0.14;
        ctx.fillStyle = style.color;
      } else {
        if (style.preset === 'soft') { ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = px * 0.25; ctx.shadowOffsetY = px * 0.05; }
        ctx.fillStyle = style.color;
      }
      ctx.fillText(word.text, x, base);
      ctx.restore();
      x += word.w + space;
    }
  });
  ctx.restore();
}
