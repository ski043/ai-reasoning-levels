// Titles, captions and shapes, drawn with Canvas 2D in both browser and server.
import type { Anim, Title } from './model.ts';
import { FONT_FALLBACK, resolveFace } from './fonts.ts';
import { clamp, fadeEnvelope, keyframeValue } from './time.ts';

export type Ctx = CanvasRenderingContext2D;

export interface ItemBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Radians. */
  rotation: number;
}

export interface AnimState {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  blur: number;
  /** Visible part for wipe (0..1) and typewriter (0..1). */
  wipe: number;
  reveal: number;
}

const easeOut = (x: number): number => 1 - (1 - x) ** 3;
const easeOutBack = (x: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
};
const easeOutBounce = (x: number): number => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
};

function applyAnim(state: AnimState, anim: Anim, p: number, W: number, H: number): void {
  p = clamp(p, 0, 1);
  if (p >= 1) return;
  const e = easeOut(p);
  switch (anim.type) {
    case 'fade':
      state.alpha *= p;
      break;
    case 'slide-up':
      state.alpha *= clamp(p * 2, 0, 1);
      state.dy += (1 - e) * 0.08 * H;
      break;
    case 'slide-down':
      state.alpha *= clamp(p * 2, 0, 1);
      state.dy -= (1 - e) * 0.08 * H;
      break;
    case 'slide-left':
      state.alpha *= clamp(p * 2, 0, 1);
      state.dx += (1 - e) * 0.12 * W;
      break;
    case 'slide-right':
      state.alpha *= clamp(p * 2, 0, 1);
      state.dx -= (1 - e) * 0.12 * W;
      break;
    case 'pop':
      state.alpha *= clamp(p * 3, 0, 1);
      state.scale *= 0.4 + 0.6 * easeOutBack(p);
      break;
    case 'zoom':
      state.alpha *= p;
      state.scale *= 1 + (1 - e) * 0.6;
      break;
    case 'blur':
      state.alpha *= p;
      state.blur += (1 - e) * 0.025 * H;
      break;
    case 'wipe':
      state.wipe *= e;
      break;
    case 'typewriter':
      state.reveal *= p;
      break;
    case 'bounce':
      state.alpha *= clamp(p * 3, 0, 1);
      state.dy -= (1 - easeOutBounce(p)) * 0.18 * H;
      break;
    default:
      break;
  }
}

export function animState(
  item: { animIn?: Anim; animOut?: Anim },
  local: number,
  duration: number,
  W: number,
  H: number,
): AnimState {
  const s: AnimState = { alpha: 1, dx: 0, dy: 0, scale: 1, blur: 0, wipe: 1, reveal: 1 };
  if (item.animIn && item.animIn.type !== 'none' && item.animIn.duration > 0) {
    applyAnim(s, item.animIn, local / Math.min(item.animIn.duration, duration), W, H);
  }
  if (item.animOut && item.animOut.type !== 'none' && item.animOut.duration > 0) {
    applyAnim(s, item.animOut, (duration - local) / Math.min(item.animOut.duration, duration), W, H);
  }
  return s;
}

export interface TextLine {
  text: string;
  width: number;
  x: number;
  baseline: number;
}

export interface TextLayout {
  fontSize: number;
  font: string;
  letterSpacing: number;
  lines: TextLine[];
  capHeight: number;
  descent: number;
  advance: number;
  width: number;
  top: number;
  bottom: number;
}

const WRAP_HEIGHT = 1080;

function wrapLine(ctx: Ctx, line: string, max: number): string[] {
  const words = line.split(' ');
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > max) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  out.push(cur);
  return out;
}

export function layoutText(ctx: Ctx, t: Title, W: number, H: number, cx: number, cy: number): TextLayout {
  const fontSize = Math.max(1, t.size * H);
  const face = resolveFace(t.font, t.weight, t.italic);
  const font = `${fontSize}px "${face.name}", ${FONT_FALLBACK}`;
  const ls = (t.letterSpacing ?? 0) * fontSize;
  ctx.font = font;
  ctx.letterSpacing = `${ls}px`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let text = t.text ?? '';
  if (t.uppercase) text = text.toUpperCase();
  let lines = text.split('\n');
  if (t.maxWidth && t.maxWidth > 0) {
    // Break lines as if the picture were always this tall, so that the small
    // preview and the full-size export break them at the same places.
    const scale = WRAP_HEIGHT / H;
    ctx.font = `${fontSize * scale}px "${face.name}", ${FONT_FALLBACK}`;
    ctx.letterSpacing = `${ls * scale}px`;
    lines = lines.flatMap((l) => wrapLine(ctx, l, t.maxWidth! * W * scale));
    ctx.font = font;
    ctx.letterSpacing = `${ls}px`;
  }
  const capHeight = ctx.measureText('H').actualBoundingBoxAscent || fontSize * 0.72;
  const descent = ctx.measureText('p').actualBoundingBoxDescent || fontSize * 0.22;
  const advance = fontSize * (t.lineHeight ?? 1.22);
  const widths = lines.map((l) => Math.max(0, ctx.measureText(l).width - (l ? ls : 0)));
  const width = Math.max(0, ...widths);
  const blockHeight = capHeight + (lines.length - 1) * advance;
  const top = cy - blockHeight / 2;
  const align = t.align ?? 'center';
  const out = lines.map((line, i) => {
    const w = widths[i];
    const x = align === 'left' ? cx - width / 2 : align === 'right' ? cx + width / 2 - w : cx - w / 2;
    return { text: line, width: w, x, baseline: top + capHeight + i * advance };
  });
  return {
    fontSize,
    font,
    letterSpacing: ls,
    lines: out,
    capHeight,
    descent,
    advance,
    width,
    top,
    bottom: top + blockHeight,
  };
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, clamp(r, 0, Math.min(w, h) / 2));
}

function boxRects(t: Title, L: TextLayout): { x: number; y: number; w: number; h: number }[] {
  if (!t.box) return [];
  const pad = t.box.padding * L.fontSize;
  const padY = pad * 0.7;
  const rect = (x: number, w: number, top: number, bottom: number) => ({
    x: x - pad,
    y: top - padY,
    w: w + pad * 2,
    h: bottom - top + padY * 2,
  });
  if (t.box.perLine) {
    return L.lines
      .filter((l) => l.text)
      .map((l) => rect(l.x, l.width, l.baseline - L.capHeight, l.baseline + L.descent * 0.55));
  }
  const align = t.align ?? 'center';
  const first = L.lines[0];
  const x = align === 'center' ? first.x + first.width / 2 - L.width / 2 : Math.min(...L.lines.map((l) => l.x));
  return [rect(x, L.width, L.top, L.bottom + L.descent * 0.55)];
}

/** Index of the caption word spoken at `local`, or -1 before the first word. */
export function activeWord(words: { t: number }[], local: number): number {
  let idx = -1;
  for (let i = 0; i < words.length; i++) {
    if (words[i].t <= local + 1e-6) idx = i;
    else break;
  }
  return idx;
}

interface WordPos {
  text: string;
  x: number;
  width: number;
  line: number;
  index: number;
}

function wordPositions(ctx: Ctx, L: TextLayout): WordPos[] {
  const out: WordPos[] = [];
  let index = 0;
  L.lines.forEach((line, li) => {
    const parts = line.text.split(' ');
    let prefix = '';
    for (const part of parts) {
      if (part) {
        const x = line.x + (prefix ? ctx.measureText(prefix).width : 0);
        const width = Math.max(0, ctx.measureText(part).width - L.letterSpacing);
        out.push({ text: part, x, width, line: li, index: index++ });
      }
      prefix += `${part} `;
    }
  });
  return out;
}

function setShadow(ctx: Ctx, t: Title, fontSize: number, on: boolean): void {
  if (on && t.shadow) {
    ctx.shadowColor = t.shadow.color;
    ctx.shadowBlur = t.shadow.blur * fontSize;
    ctx.shadowOffsetX = t.shadow.x * fontSize;
    ctx.shadowOffsetY = t.shadow.y * fontSize;
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
}

function fillStyleFor(ctx: Ctx, t: Title, L: TextLayout): string | CanvasGradient {
  if (!t.color2) return t.color;
  const g = ctx.createLinearGradient(0, L.top, 0, L.bottom + L.descent * 0.5);
  g.addColorStop(0, t.color);
  g.addColorStop(1, t.color2);
  return g;
}

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|[#*0-9]\uFE0F?\u20E3/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * fillText or strokeText, with emoji at the same height everywhere. Chrome and
 * the server's canvas put colour glyphs differently around the baseline, but
 * both report where the glyph cell starts, so emoji are placed by that.
 */
function glyphs(ctx: Ctx, method: 'fillText' | 'strokeText', text: string, x: number, y: number, fontSize: number): void {
  if (!EMOJI.test(text)) {
    ctx[method](text, x, y);
    return;
  }
  let prefix = '';
  let run = '';
  let emoji = false;
  const flush = () => {
    if (!run) return;
    const dx = prefix ? ctx.measureText(prefix).width : 0;
    const dy = emoji ? ctx.measureText(run).actualBoundingBoxAscent - fontSize * 0.88 : 0;
    ctx[method](run, x + dx, y + dy);
    prefix += run;
    run = '';
  };
  for (const { segment } of graphemes.segment(text)) {
    const is = EMOJI.test(segment);
    if (is !== emoji) flush();
    emoji = is;
    run += segment;
  }
  flush();
}

/** Draws a text run with outline and shadow. */
function paintRun(ctx: Ctx, t: Title, L: TextLayout, text: string, x: number, y: number, fill: string | CanvasGradient): void {
  if (t.stroke && t.stroke.width > 0) {
    setShadow(ctx, t, L.fontSize, true);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = t.stroke.color;
    ctx.lineWidth = t.stroke.width * L.fontSize * 2;
    glyphs(ctx, 'strokeText', text, x, y, L.fontSize);
    setShadow(ctx, t, L.fontSize, false);
    ctx.fillStyle = fill;
    glyphs(ctx, 'fillText', text, x, y, L.fontSize);
  } else {
    setShadow(ctx, t, L.fontSize, true);
    ctx.fillStyle = fill;
    glyphs(ctx, 'fillText', text, x, y, L.fontSize);
    setShadow(ctx, t, L.fontSize, false);
  }
}

function paintText(ctx: Ctx, t: Title, L: TextLayout, local: number, reveal: number): void {
  for (const r of boxRects(t, L)) {
    ctx.fillStyle = t.box!.color;
    roundedRect(ctx, r.x, r.y, r.w, r.h, t.box!.radius * L.fontSize);
    ctx.fill();
  }
  const fill = fillStyleFor(ctx, t, L);
  const words = t.words && t.words.length > 0 ? t.words : null;

  if (words && t.highlight) {
    const positions = wordPositions(ctx, L);
    const active = activeWord(words, local);
    const h = t.highlight;
    for (const w of positions) {
      const line = L.lines[w.line];
      const isActive = w.index === active;
      if (h.style === 'reveal' && w.index > active) continue;
      if (h.style === 'box' && isActive) {
        const pad = L.fontSize * 0.16;
        ctx.fillStyle = h.color;
        roundedRect(ctx, w.x - pad, line.baseline - L.capHeight - pad, w.width + pad * 2, L.capHeight + pad * 2, L.fontSize * 0.18);
        ctx.fill();
        paintRun(ctx, t, L, w.text, w.x, line.baseline, fill);
      } else if (h.style === 'grow' && isActive) {
        ctx.save();
        const mx = w.x + w.width / 2;
        const my = line.baseline - L.capHeight / 2;
        ctx.translate(mx, my);
        ctx.scale(1.14, 1.14);
        ctx.translate(-mx, -my);
        paintRun(ctx, t, L, w.text, w.x, line.baseline, h.color);
        ctx.restore();
      } else {
        paintRun(ctx, t, L, w.text, w.x, line.baseline, isActive && h.style !== 'box' ? h.color : fill);
      }
    }
    return;
  }

  // Typewriter: keep the final layout, draw a growing prefix.
  let budget = Infinity;
  if (reveal < 1) {
    const total = L.lines.reduce((n, l) => n + [...l.text].length, 0);
    budget = Math.floor(total * reveal + 1e-6);
  }
  for (const line of L.lines) {
    if (budget <= 0) break;
    const chars = [...line.text];
    const text = chars.length <= budget ? line.text : chars.slice(0, budget).join('');
    budget -= chars.length;
    if (text) paintRun(ctx, t, L, text, line.x, line.baseline, fill);
  }
}

function paintShape(ctx: Ctx, t: Title, w: number, h: number, cx: number, cy: number, H: number, progress: number): void {
  const s = t.shape!;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const sw = s.strokeWidth * H;
  setShadow(ctx, t, H * 0.05, true);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const paint = () => {
    if (s.fill) {
      ctx.fillStyle = s.fill;
      ctx.fill();
    }
    setShadow(ctx, t, H * 0.05, false);
    if (s.stroke && sw > 0) {
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = sw;
      ctx.stroke();
    }
  };
  switch (s.type) {
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      paint();
      break;
    case 'line':
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy);
      ctx.strokeStyle = s.stroke ?? s.fill ?? t.color;
      ctx.lineWidth = Math.max(1, sw);
      ctx.stroke();
      break;
    case 'arrow': {
      const head = Math.min(w * 0.45, h * 1.1);
      const shaft = h * 0.42;
      ctx.beginPath();
      ctx.moveTo(x, cy - shaft / 2);
      ctx.lineTo(x + w - head, cy - shaft / 2);
      ctx.lineTo(x + w - head, y);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(x + w - head, y + h);
      ctx.lineTo(x + w - head, cy + shaft / 2);
      ctx.lineTo(x, cy + shaft / 2);
      ctx.closePath();
      paint();
      break;
    }
    case 'star': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 0.5 : 0.22;
        const px = cx + Math.cos(a) * w * r;
        const py = cy + Math.sin(a) * h * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      paint();
      break;
    }
    case 'progress': {
      roundedRect(ctx, x, y, w, h, (s.radius ?? 0.5) * h);
      ctx.fillStyle = s.stroke ?? 'rgba(255,255,255,0.25)';
      ctx.fill();
      setShadow(ctx, t, H * 0.05, false);
      if (progress > 0) {
        roundedRect(ctx, x, y, Math.max(h, w * progress), h, (s.radius ?? 0.5) * h);
        ctx.fillStyle = s.fill ?? t.color;
        ctx.fill();
      }
      break;
    }
    default:
      roundedRect(ctx, x, y, w, h, (s.radius ?? 0) * Math.min(w, h));
      paint();
  }
  setShadow(ctx, t, 0, false);
}

export interface TitleGeometry {
  box: ItemBox;
  layout: TextLayout | null;
  anim: AnimState;
  alpha: number;
}

/** Position, size and animation of a title at `local` seconds (no drawing). */
export function titleGeometry(ctx: Ctx, t: Title, local: number, duration: number, W: number, H: number): TitleGeometry {
  const anim = animState(t, local, duration, W, H);
  const x = keyframeValue(t.keyframes?.x, local, t.x);
  const y = keyframeValue(t.keyframes?.y, local, t.y);
  const scale = keyframeValue(t.keyframes?.scale, local, 1);
  const rotation = ((keyframeValue(t.keyframes?.rotation, local, t.rotation ?? 0) || 0) * Math.PI) / 180;
  let alpha = keyframeValue(t.keyframes?.opacity, local, t.opacity ?? 1);
  alpha *= fadeEnvelope(local, duration, t.fadeIn ?? 0, t.fadeOut ?? 0);
  alpha *= anim.alpha;
  const cx = x * W + anim.dx;
  const cy = y * H + anim.dy;
  const s = scale * anim.scale;
  if (t.shape) {
    return {
      box: { cx, cy, w: t.shape.width * W * s, h: t.shape.height * H * s, rotation },
      layout: null,
      anim,
      alpha: clamp(alpha, 0, 1),
    };
  }
  const layout = layoutText(ctx, t, W, H, cx, cy);
  const pad = t.box ? t.box.padding * layout.fontSize : layout.fontSize * 0.12;
  const width = layout.width + pad * 2;
  const height = layout.bottom - layout.top + layout.descent + pad * 1.4;
  return {
    box: { cx, cy: cy + layout.descent * 0.4 * s, w: width * s, h: height * s, rotation },
    layout,
    anim,
    alpha: clamp(alpha, 0, 1),
  };
}

export interface Surface {
  canvas: CanvasImageSource;
  ctx: Ctx;
}

/**
 * Draws one title or shape. Fading items with outlines or boxes are painted
 * opaque on a scratch surface first, so the layers do not shine through.
 */
export function drawTitle(
  ctx: Ctx,
  t: Title,
  local: number,
  duration: number,
  W: number,
  H: number,
  scratch?: () => Surface,
): void {
  ctx.save();
  const g = titleGeometry(ctx, t, local, duration, W, H);
  ctx.restore();
  if (g.alpha <= 0.001 || g.anim.wipe <= 0.001) return;
  const layered = !!(t.stroke || t.box || t.shadow || t.shape || t.highlight);
  if (g.alpha < 0.999 && layered && scratch) {
    const s = scratch();
    s.ctx.clearRect(0, 0, W, H);
    paintTitle(s.ctx, t, local, duration, W, H, g, 1);
    ctx.save();
    ctx.globalAlpha *= g.alpha;
    ctx.drawImage(s.canvas, 0, 0);
    ctx.restore();
  } else {
    paintTitle(ctx, t, local, duration, W, H, g, g.alpha);
  }
}

function paintTitle(
  ctx: Ctx,
  t: Title,
  local: number,
  duration: number,
  W: number,
  H: number,
  g: TitleGeometry,
  alpha: number,
): void {
  const cx = keyframeValue(t.keyframes?.x, local, t.x) * W + g.anim.dx;
  const cy = keyframeValue(t.keyframes?.y, local, t.y) * H + g.anim.dy;
  const scale = keyframeValue(t.keyframes?.scale, local, 1) * g.anim.scale;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  if (g.box.rotation) ctx.rotate(g.box.rotation);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
  if (g.anim.blur > 0.3) ctx.filter = `blur(${g.anim.blur.toFixed(2)}px)`;
  if (g.anim.wipe < 1) {
    const w = (g.box.w / scale) * 1.3;
    const h = (g.box.h / scale) * 2;
    ctx.beginPath();
    ctx.rect(cx - w / 2, cy - h / 2, w * g.anim.wipe, h);
    ctx.clip();
  }
  if (t.shape) {
    const progress = duration > 0 ? clamp(local / duration, 0, 1) : 0;
    paintShape(ctx, t, t.shape.width * W, t.shape.height * H, cx, cy, H, progress);
  } else if (g.layout) {
    ctx.font = g.layout.font;
    ctx.letterSpacing = `${g.layout.letterSpacing}px`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    paintText(ctx, t, g.layout, local, g.anim.reveal);
  }
  ctx.restore();
}
