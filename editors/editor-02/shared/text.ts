import type { TextStyle } from './types.ts';
import { cssFont, fontOf } from './fonts.ts';
import { clamp, easeBack, easeOut, num } from './timing.ts';
import { hexRgb } from './color.ts';

export const rgba = (hex: string | undefined, a: number, d = '#000000') => {
  const [r, g, b] = hexRgb(hex, d);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
};
interface Word { text: string; x: number; w: number; i: number }
interface Line { text: string; w: number; words: Word[]; x: number; y: number }
export interface Layout { lines: Line[]; w: number; h: number; px: number; lh: number; cap: number; words: number; chars: number }

export function layoutText(ctx: any, s: TextStyle, raw: string, px: number, maxW: number): Layout {
  const f = fontOf(s.font);
  ctx.font = cssFont(s.font, num(s.weight, 700), px);
  const ls = num(s.letterSpacing, 0, -0.2, 2) * px;
  ctx.letterSpacing = `${ls}px`;
  const text = s.uppercase ? raw.toUpperCase() : raw;
  const wid = (t: string) => Math.max(0, ctx.measureText(t).width - (t ? ls : 0));
  const rows: string[] = [];
  for (const para of text.replace(/\r/g, '').split('\n')) {
    if (!maxW || wid(para) <= maxW) { rows.push(para); continue; }
    let cur = '';
    for (const w of para.split(' ')) {
      const next = cur ? cur + ' ' + w : w;
      if (cur && wid(next) > maxW) { rows.push(cur); cur = w; } else cur = next;
      while (cur.length > 1 && wid(cur) > maxW) {
        const cs = [...cur]; let k = cs.length - 1;
        while (k > 1 && wid(cs.slice(0, k).join('')) > maxW) k--;
        rows.push(cs.slice(0, k).join('')); cur = cs.slice(k).join('');
      }
    }
    rows.push(cur);
  }
  const lh = px * num(s.lineHeight, 1.18, 0.5, 4), cap = f.cap * px;
  const lines: Line[] = []; let W = 0, wi = 0, chars = 0;
  for (const text of rows) {
    const words: Word[] = []; const re = /\S+/g; let m: RegExpExecArray | null;
    while ((m = re.exec(text))) words.push({ text: m[0], x: ctx.measureText(text.slice(0, m.index)).width, w: wid(m[0]), i: wi++ });
    const w = wid(text); W = Math.max(W, w); chars += [...text].length;
    lines.push({ text, w, words, x: 0, y: 0 });
  }
  const box = maxW && rows.length > 1 && s.align && s.align !== 'center' ? Math.max(W, 0) : W;
  const h = (rows.length - 1) * lh + cap;
  lines.forEach((l, i) => {
    l.x = s.align === 'left' ? -box / 2 : s.align === 'right' ? box / 2 - l.w : -l.w / 2;
    l.y = -h / 2 + cap + i * lh;
  });
  return { lines, w: box, h, px, lh, cap, words: wi, chars };
}

export interface TextFx {
  /** 0–1 typewriter */ type?: number;
  /** 0–1 words popping in one after another */ words?: number;
  /** word that is spoken now */ active?: number; highlight?: string; mode?: string;
}

function round(ctx: any, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
}

/** Draws text centred on the origin. `H` is the picture height. */
export function drawText(ctx: any, s: TextStyle & { color?: string }, L: Layout, H: number, fx: TextFx = {}) {
  const { px } = L;
  ctx.font = cssFont(s.font, num(s.weight, 700), px);
  ctx.letterSpacing = `${num(s.letterSpacing, 0, -0.2, 2) * px}px`;
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  if (s.bg && num(s.bgOpacity, 1) > 0) {
    ctx.fillStyle = rgba(s.bg, num(s.bgOpacity, 1, 0, 1));
    const pad = num(s.bgPad, 0.3, 0, 3) * px, r = num(s.bgRadius, 0.12, 0, 3) * px;
    if (s.bgPerLine) for (const l of L.lines) { if (l.w) { round(ctx, l.x - pad, l.y - L.cap - pad * 0.62, l.w + pad * 2, L.cap + pad * 1.24, r); ctx.fill(); } }
    else { round(ctx, -L.w / 2 - pad, -L.h / 2 - pad * 0.75, L.w + pad * 2, L.h + pad * 1.5, r); ctx.fill(); }
  }
  let fill: any = s.color ?? '#ffffff';
  if (s.color2) {
    fill = ctx.createLinearGradient(0, -L.h / 2, 0, L.h / 2);
    fill.addColorStop(0, rgba(s.color, 1, '#ffffff')); fill.addColorStop(1, rgba(s.color2, 1, '#ffffff'));
  } else fill = rgba(s.color, 1, '#ffffff');
  const sw = num(s.strokeWidth, 0, 0, 1) * px, so = num(s.shadowOpacity, s.shadowColor ? 0.6 : 0, 0, 1);
  const put = (t: string, x: number, y: number, style: any) => {
    ctx.save();
    if (s.italic) { ctx.transform(1, 0, -0.21, 1, 0.21 * y, 0); }
    if (so > 0) {
      ctx.shadowColor = rgba(s.shadowColor, so); ctx.shadowBlur = num(s.shadowBlur, 0.15, 0, 3) * px;
      ctx.shadowOffsetX = num(s.shadowX, 0, -2, 2) * px; ctx.shadowOffsetY = num(s.shadowY, 0.05, -2, 2) * px;
    }
    if (sw > 0) {
      ctx.lineWidth = sw * 2; ctx.lineJoin = 'round'; ctx.miterLimit = 2; ctx.strokeStyle = rgba(s.strokeColor, 1);
      ctx.strokeText(t, x, y); ctx.shadowColor = 'rgba(0,0,0,0)';
    }
    ctx.fillStyle = style; ctx.fillText(t, x, y);
    ctx.restore();
  };
  if (fx.type != null) {
    let left = Math.ceil(clamp(fx.type, 0, 1) * L.chars);
    for (const l of L.lines) { const cs = [...l.text]; if (left > 0) put(cs.slice(0, left).join(''), l.x, l.y, fill); left -= cs.length; }
    return;
  }
  if (fx.words != null || fx.active != null) {
    for (const l of L.lines) for (const w of l.words) {
      const cx = l.x + w.x + w.w / 2, cy = l.y - L.cap / 2;
      if (fx.words != null) {
        const p = clamp(fx.words * (L.words + 2) / 3 - w.i / 3, 0, 1);
        if (p <= 0) continue;
        ctx.save(); ctx.globalAlpha *= Math.min(1, p * 1.6);
        const k = 0.6 + 0.4 * easeBack(p);
        ctx.translate(cx, cy + (1 - easeOut(p)) * px * 0.35); ctx.scale(k, k);
        put(w.text, -w.w / 2, L.cap / 2, fill); ctx.restore();
      } else {
        if (fx.mode === 'word' && w.i !== fx.active) continue;
        if (fx.mode === 'build' && w.i > fx.active!) continue;
        const on = w.i === fx.active && fx.mode !== 'word' ? rgba(fx.highlight, 1, '#ffd23f') : fill;
        if (fx.mode === 'word') put(w.text, -w.w / 2, L.cap / 2, fill);
        else put(w.text, l.x + w.x, l.y, on);
      }
    }
    return;
  }
  for (const l of L.lines) put(l.text, l.x, l.y, fill);
}
