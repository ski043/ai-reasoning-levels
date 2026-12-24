import type { Title, Caption, CaptionStyle } from './types.ts';
import { clamp, num, fadeAt, animated } from './timeline.ts';
import { fontCss } from './fonts.ts';
import { rgba } from './color.ts';

type Ctx = any; // CanvasRenderingContext2D in the browser, SKRSContext2D on the server

export interface AnimState { alpha: number; dx: number; dy: number; scale: number; rot: number; reveal: number; words: number; wipe: number }
const out3 = (p: number) => 1 - Math.pow(1 - p, 3);
const back = (p: number) => { const c = 1.9; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };

export const ANIMS: [string, string][] = [
  ['none', 'None'], ['fade', 'Fade'], ['rise', 'Rise'], ['drop', 'Drop'], ['left', 'From left'], ['right', 'From right'],
  ['pop', 'Pop'], ['zoom', 'Zoom'], ['spin', 'Spin'], ['wipe', 'Wipe'],
];
export const TEXT_ANIMS: [string, string][] = [...ANIMS, ['type', 'Typewriter'], ['words', 'Word by word']];
export const LOOPS: [string, string][] = [['none', 'None'], ['pulse', 'Pulse'], ['float', 'Float'], ['shake', 'Shake'], ['swing', 'Swing'], ['blink', 'Blink']];

function applyAnim(s: AnimState, type: string, p: number) {
  const e = out3(p);
  switch (type) {
    case 'fade': s.alpha *= p; break;
    case 'rise': s.alpha *= clamp(p * 1.6, 0, 1); s.dy += (1 - e) * 0.08; break;
    case 'drop': s.alpha *= clamp(p * 1.6, 0, 1); s.dy -= (1 - e) * 0.08; break;
    case 'left': s.alpha *= clamp(p * 1.6, 0, 1); s.dx -= (1 - e) * 0.25; break;
    case 'right': s.alpha *= clamp(p * 1.6, 0, 1); s.dx += (1 - e) * 0.25; break;
    case 'pop': s.alpha *= clamp(p * 3, 0, 1); s.scale *= Math.max(0.001, back(p)); break;
    case 'zoom': s.alpha *= clamp(p * 1.6, 0, 1); s.scale *= 1.6 - 0.6 * e; break;
    case 'spin': s.alpha *= clamp(p * 2, 0, 1); s.scale *= Math.max(0.001, e); s.rot += (1 - e) * -120; break;
    case 'wipe': s.wipe = Math.min(s.wipe, e); break;
    case 'type': s.reveal = Math.min(s.reveal, p); break;
    case 'words': s.words = Math.min(s.words, p); break;
  }
}
export function animState(item: any, rel: number, dur: number): AnimState {
  const s: AnimState = { alpha: fadeAt(rel, dur, item.fadeIn, item.fadeOut), dx: 0, dy: 0, scale: 1, rot: 0, reveal: 1, words: 1, wipe: 1 };
  const a = item.animIn, b = item.animOut;
  if (a && a.type && a.type !== 'none' && a.duration > 0 && rel < a.duration) applyAnim(s, a.type, clamp(rel / a.duration, 0, 1));
  if (b && b.type && b.type !== 'none' && b.duration > 0 && dur - rel < b.duration) applyAnim(s, b.type, clamp((dur - rel) / b.duration, 0, 1));
  const w = rel * Math.PI * 2;
  switch (item.loop) {
    case 'pulse': s.scale *= 1 + 0.05 * Math.sin(w * 1.2); break;
    case 'float': s.dy += 0.012 * Math.sin(w * 0.5); break;
    case 'shake': s.dx += 0.004 * Math.sin(w * 9); s.dy += 0.004 * Math.cos(w * 7); break;
    case 'swing': s.rot += 5 * Math.sin(w * 0.7); break;
    case 'blink': s.alpha *= (rel * 1.5) % 1 < 0.6 ? 1 : 0; break;
  }
  return s;
}

function wrap(ctx: Ctx, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (ctx.measureText(para).width <= maxW) { out.push(para); continue; }
    let line = '';
    for (const word of para.split(/(?<= )/)) {
      if (line && ctx.measureText((line + word).trimEnd()).width > maxW) { out.push(line.trimEnd()); line = word; } else line += word;
    }
    out.push(line.trimEnd());
  }
  return out;
}

export interface TextLayout { lines: { text: string; w: number }[]; px: number; lineH: number; cap: number; w: number; h: number; pad: number }
export function layoutTitle(ctx: Ctx, t: Title, W: number, H: number): TextLayout {
  const px = Math.max(1, t.size * H);
  ctx.font = fontCss(px, t.font, t.weight, t.italic);
  ctx.letterSpacing = `${(num(t.letterSpacing, 0) * px).toFixed(2)}px`;
  const text = t.uppercase ? t.text.toUpperCase() : t.text;
  const lines = wrap(ctx, text, num(t.width, 0.94) * W).map((s) => ({ text: s, w: ctx.measureText(s).width as number }));
  const m = ctx.measureText('H');
  const lineH = px * num(t.lineHeight, 1.15);
  const pad = t.background ? px * num(t.backgroundPadding, 0.3) : 0;
  return { lines, px, lineH, cap: m.actualBoundingBoxAscent || px * 0.72, w: Math.max(...lines.map((l) => l.w), px * 0.2), h: lines.length * lineH, pad };
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + q, y); ctx.lineTo(x + w - q, y); ctx.arcTo(x + w, y, x + w, y + q, q);
  ctx.lineTo(x + w, y + h - q); ctx.arcTo(x + w, y + h, x + w - q, y + h, q);
  ctx.lineTo(x + q, y + h); ctx.arcTo(x, y + h, x, y + h - q, q);
  ctx.lineTo(x, y + q); ctx.arcTo(x, y, x + q, y, q); ctx.closePath();
}

export function drawTitle(ctx: Ctx, t: Title, time: number, W: number, H: number) {
  if (!t.text) return;
  const rel = time - t.start, dur = t.end - t.start, s = animState(t, rel, dur);
  const alpha = s.alpha * clamp(animated(t, 'opacity', rel, num(t.opacity, 1)), 0, 1);
  if (alpha <= 0.001) return;
  ctx.save();
  const L = layoutTitle(ctx, t, W, H);
  ctx.translate((animated(t, 'x', rel, t.x) + s.dx) * W, (animated(t, 'y', rel, t.y) + s.dy) * H);
  ctx.rotate(((animated(t, 'rotation', rel, num(t.rotation, 0)) + s.rot) * Math.PI) / 180);
  const sc = s.scale * animated(t, 'scale', rel, 1);
  ctx.scale(sc, sc);
  ctx.globalAlpha = alpha;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  const bw = L.w + L.pad * 2, bh = L.h + L.pad;
  if (s.wipe < 1) { ctx.beginPath(); ctx.rect(-bw / 2 - L.px * 0.2, -bh / 2 - L.px * 0.3, (bw + L.px * 0.4) * s.wipe, bh + L.px * 0.6); ctx.clip(); }
  if (t.background) {
    ctx.fillStyle = rgba(t.background, num(t.backgroundOpacity, 1));
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, num(t.backgroundRadius, 0.15) * L.px); ctx.fill();
  }
  let fill: any = t.color;
  if (t.gradient) { fill = ctx.createLinearGradient(0, -L.h / 2, 0, L.h / 2); fill.addColorStop(0, t.color); fill.addColorStop(1, t.gradient); }
  const align = t.align || 'center';
  const total = L.lines.reduce((n, l) => n + l.text.length, 0);
  let budget = s.reveal < 1 ? Math.floor(total * s.reveal + 1e-6) : Infinity;
  const nWords = s.words < 1 ? L.lines.reduce((n, l) => n + l.text.split(' ').length, 0) : 0;
  let wi = 0;
  const put = (str: string, x: number, y: number) => {
    if (!str) return;
    const sw = num(t.strokeWidth, 0) * L.px, sh = num(t.shadow, 0);
    if (sh > 0) { ctx.shadowColor = rgba(t.shadowColor || '#000000', 0.75); ctx.shadowBlur = sh * L.px * 0.35; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = sh * L.px * 0.06; }
    if (sw > 0) {
      ctx.strokeStyle = t.strokeColor || '#000000'; ctx.lineWidth = sw * 2; ctx.strokeText(str, x, y);
      ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    }
    ctx.fillStyle = fill; ctx.fillText(str, x, y);
    ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  };
  L.lines.forEach((l, i) => {
    const x = align === 'left' ? -L.w / 2 : align === 'right' ? L.w / 2 - l.w : -l.w / 2;
    const y = -L.h / 2 + L.lineH * i + L.lineH / 2 + L.cap / 2;
    if (nWords) {
      let pre = '';
      for (const w of l.text.split(' ')) {
        const q = clamp((s.words * (nWords + 1) - wi) / 2, 0, 1); wi++;
        ctx.globalAlpha = alpha * q;
        put(w, x + ctx.measureText(pre).width, y + (1 - out3(q)) * L.px * 0.35);
        pre += w + ' ';
      }
      ctx.globalAlpha = alpha;
    } else {
      put(budget >= l.text.length ? l.text : Array.from(l.text.slice(0, Math.max(0, budget))).join(''), x, y);
      budget -= l.text.length;
    }
  });
  ctx.restore();
}

export const DEFAULT_CAPTION_STYLE: Required<CaptionStyle> = {
  mode: 'plain', font: 'Inter', weight: 700, size: 0.055, y: 0.86, color: '#ffffff', highlight: '#ffd23f',
  strokeWidth: 0.07, strokeColor: '#000000', background: null, backgroundOpacity: 0.7, uppercase: false, shadow: 0.4,
};
export const captionStyle = (s?: CaptionStyle): Required<CaptionStyle> => ({ ...DEFAULT_CAPTION_STYLE, ...(s || {}) });

export function drawCaption(ctx: Ctx, c: Caption, style: CaptionStyle | undefined, time: number, W: number, H: number) {
  const st = captionStyle(style);
  const text = (st.uppercase ? c.text.toUpperCase() : c.text).trim();
  if (!text) return;
  ctx.save();
  // Tall videos have less room, so the text follows the shorter side a little.
  const px = Math.max(1, st.size * H * Math.min(1, 0.55 + (0.45 * W) / H));
  ctx.font = fontCss(px, st.font, st.weight);
  ctx.letterSpacing = '0px';
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  let lines = wrap(ctx, text, W * 0.86);
  // Words are timed by their length: long words take longer to say.
  const words = lines.join('\n').split(/[ \n]+/).filter(Boolean);
  const weights = words.map((w) => w.length + 2), sum = weights.reduce((a, b) => a + b, 0);
  const pos = clamp((time - c.start) / Math.max(0.01, c.end - c.start), 0, 0.9999) * sum;
  let cur = 0, acc = 0;
  while (cur < words.length - 1 && acc + weights[cur] <= pos) acc += weights[cur++];
  if (st.mode === 'word') lines = [words[cur]];
  const cap = ctx.measureText('H').actualBoundingBoxAscent || px * 0.72, lineH = px * 1.25, h = lines.length * lineH;
  const cx = W / 2, cy = st.y * H;
  const widths = lines.map((l) => ctx.measureText(l).width as number), bw = Math.max(...widths);
  if (st.background && st.mode !== 'word') {
    ctx.fillStyle = rgba(st.background, st.backgroundOpacity);
    roundRect(ctx, cx - bw / 2 - px * 0.4, cy - h / 2 - px * 0.12, bw + px * 0.8, h + px * 0.24, px * 0.2); ctx.fill();
  }
  if (st.mode === 'word') {
    const inP = clamp((pos - acc) / weights[cur] * 4, 0, 1), k = 0.8 + 0.2 * out3(inP);
    ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy);
  }
  let wi = 0;
  lines.forEach((l, i) => {
    let x = cx - widths[i] / 2;
    const y = cy - h / 2 + lineH * i + lineH / 2 + cap / 2;
    const put = (s: string, sx: number, color: string) => {
      if (st.shadow > 0) { ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = st.shadow * px * 0.3; ctx.shadowOffsetY = px * 0.04; }
      if (st.strokeWidth > 0) { ctx.strokeStyle = st.strokeColor; ctx.lineWidth = st.strokeWidth * px * 2; ctx.strokeText(s, sx, y); ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
      ctx.fillStyle = color; ctx.fillText(s, sx, y);
      ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    };
    if (st.mode === 'plain') return put(l, x, st.color);
    if (st.mode === 'word') return put(l, x, st.highlight);
    let pre = '';
    const ws = l.split(' ').filter(Boolean);
    const at = ws.map((w) => { const o = ctx.measureText(pre).width; pre += w + ' '; return { w, x: x + o, width: ctx.measureText(w).width as number }; });
    const base = wi;
    if (st.mode === 'box') at.forEach((a, k) => {
      if (base + k !== cur) return;
      ctx.fillStyle = st.highlight; roundRect(ctx, a.x - px * 0.14, y - cap / 2 - px * 0.56, a.width + px * 0.28, px * 1.12, px * 0.18); ctx.fill();
    });
    at.forEach((a, k) => put(a.w, a.x, st.mode === 'highlight' && base + k === cur ? st.highlight : st.mode === 'karaoke' && base + k <= cur ? st.highlight : st.color));
    wi += ws.length;
  });
  ctx.restore();
}
