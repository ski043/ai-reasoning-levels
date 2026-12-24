import type { Caption, CaptionStyle, Title } from './model.ts';
import { clamp } from './model.ts';

export type Ctx = CanvasRenderingContext2D;
export interface FontFace_ { w: number; i: boolean; file: string }
export interface FontFamily { id: string; name: string; category: string; faces: FontFace_[] }

let FONTS: FontFamily[] = [];
export const setFonts = (f: FontFamily[]) => { FONTS = f; };
export const getFonts = () => FONTS;
/** Every font file gets its own family name, so no engine ever fakes a weight or an italic. */
export const faceName = (id: string, f: { w: number; i: boolean }) => `oc-${id}-${f.w}${f.i ? 'i' : ''}`;
const FALLBACK = '"Apple Color Emoji", "PingFang SC", "Hiragino Sans", "Helvetica Neue", "Noto Color Emoji", "Noto Sans", sans-serif';

export function fontSpec(id: string | undefined, weight: number | undefined, italic: boolean | undefined, px: number): string {
  const fam = FONTS.find((f) => f.id === id) ?? FONTS.find((f) => f.id === 'inter') ?? FONTS[0];
  if (!fam) return `${px}px ${FALLBACK}`;
  const w = weight ?? 700;
  const pool = fam.faces.filter((f) => f.i === !!italic);
  const face = (pool.length ? pool : fam.faces).reduce((a, b) => (Math.abs(b.w - w) < Math.abs(a.w - w) ? b : a));
  return `${px}px "${faceName(fam.id, face)}", ${FALLBACK}`;
}

export function wrapLines(ctx: Ctx, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (maxW <= 0 || ctx.measureText(para).width <= maxW) { out.push(para); continue; }
    let line = '';
    // Break at spaces, and inside words that are wider than the line (or have no spaces at all).
    for (const tok of para.match(/\s+|\S+/g) ?? []) {
      if (ctx.measureText(line + tok).width <= maxW || (!line && /^\s+$/.test(tok))) { line += tok; continue; }
      if (line.trim()) out.push(line.trimEnd());
      line = '';
      if (/^\s+$/.test(tok)) continue;
      if (ctx.measureText(tok).width <= maxW) { line = tok; continue; }
      for (const ch of tok) { if (line && ctx.measureText(line + ch).width > maxW) { out.push(line); line = ''; } line += ch; }
    }
    if (line.trim() || !out.length) out.push(line.trimEnd());
  }
  return out;
}

export interface TextLayout { lines: { text: string; x: number; y: number; w: number }[]; w: number; h: number; cap: number; px: number }

export function layoutTitle(ctx: Ctx, t: Title, W: number, H: number): TextLayout {
  const px = t.size * H;
  ctx.font = fontSpec(t.font, t.weight, t.italic, px);
  ctx.letterSpacing = `${(t.spacing ?? 0) * px}px`;
  const sp = (t.spacing ?? 0) * px;
  const lines = wrapLines(ctx, t.upper ? t.text.toUpperCase() : t.text, (t.width ?? 0.96) * W);
  const cap = ctx.measureText('H').actualBoundingBoxAscent;
  const lh = (t.leading ?? 1.15) * px;
  const ws = lines.map((l) => Math.max(0, ctx.measureText(l).width - (l ? sp : 0)));
  const w = Math.max(...ws, 1), h = cap + (lines.length - 1) * lh;
  const al = t.align ?? 'center';
  return {
    w, h, cap, px,
    lines: lines.map((text, i) => ({ text, w: ws[i], x: al === 'left' ? -w / 2 : al === 'right' ? w / 2 - ws[i] : -ws[i] / 2, y: -h / 2 + cap + i * lh })),
  };
}

export function captionWords(c: Caption): { w: string; a: number; b: number }[] {
  const ws = c.text.split(/\s+/).filter(Boolean);
  const tot = ws.reduce((s, w) => s + w.length + 2, 0) || 1;
  let acc = 0;
  return ws.map((w) => { const a = acc / tot; acc += w.length + 2; return { w, a: c.start + a * (c.end - c.start), b: c.start + (acc / tot) * (c.end - c.start) }; });
}

export function drawCaption(ctx: Ctx, c: Caption, s: CaptionStyle, time: number, W: number, H: number) {
  const px = s.size * H * (s.mode === 'word' ? 1.6 : 1);
  ctx.save();
  ctx.font = fontSpec(s.font, s.weight, false, px);
  ctx.letterSpacing = '0px';
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  const up = (x: string) => (s.upper ? x.toUpperCase() : x);
  let words = captionWords(c);
  let cur = words.findIndex((w) => time < w.b - 1e-6);
  if (cur < 0) cur = words.length - 1;
  if (s.mode === 'word') { words = words.slice(cur, cur + 1); cur = 0; }
  const space = ctx.measureText(' ').width, cap = ctx.measureText('H').actualBoundingBoxAscent, lh = px * 1.28;
  type W_ = { text: string; x: number; w: number; i: number };
  const lines: { ws: W_[]; w: number }[] = [];
  const breaks = c.text.split('\n').map((l) => l.split(/\s+/).filter(Boolean).length);
  let row: W_[] = [], x = 0, nextBreak = breaks[0] ?? 0, bi = 0;
  words.forEach((w, i) => {
    const text = up(w.w), ww = ctx.measureText(text).width;
    if (row.length && (x + ww > s.width * W || (s.mode !== 'word' && i === nextBreak))) { lines.push({ ws: row, w: x - space }); row = []; x = 0; }
    if (s.mode !== 'word' && i === nextBreak) nextBreak += breaks[++bi] ?? Infinity;
    row.push({ text, x, w: ww, i }); x += ww + space;
  });
  if (row.length) lines.push({ ws: row, w: x - space });
  const h = cap + (lines.length - 1) * lh, y0 = s.y * H - h / 2 + cap;
  lines.forEach((ln, li) => {
    const lx = W / 2 - ln.w / 2, y = y0 + li * lh;
    if (s.bgOpacity > 0) {
      ctx.globalAlpha = s.bgOpacity; ctx.fillStyle = s.bg;
      const p = px * 0.3; ctx.beginPath(); ctx.roundRect(lx - p, y - cap - p * 0.9, ln.w + 2 * p, cap + 1.8 * p, px * 0.16); ctx.fill(); ctx.globalAlpha = 1;
    }
    // Outlines go under all letters of the line, so no outline covers a neighbouring word.
    const each = (fn: (w: W_, on: boolean) => void) => {
      for (const w of ln.ws) {
        const on = w.i === cur; ctx.save();
        if (on && (s.mode === 'pop' || s.mode === 'word')) {
          const wt = words[w.i], k = 1 + 0.16 * Math.exp(-Math.max(0, time - wt.a) * 9) + (s.mode === 'pop' ? 0.05 : 0);
          ctx.translate(lx + w.x + w.w / 2, y - cap / 2); ctx.scale(k, k); ctx.translate(-(lx + w.x + w.w / 2), -(y - cap / 2));
        }
        fn(w, on); ctx.restore();
      }
    };
    if (s.mode === 'box') each((w, on) => { if (!on) return; const p = px * 0.14; ctx.fillStyle = s.highlight; ctx.beginPath(); ctx.roundRect(lx + w.x - p, y - cap - p * 1.3, w.w + 2 * p, cap + p * 2.6, px * 0.14); ctx.fill(); });
    if (s.stroke > 0) each((w) => { ctx.lineWidth = s.stroke * px * 2; ctx.strokeStyle = s.strokeColor; ctx.strokeText(w.text, lx + w.x, y); });
    each((w, on) => {
      const lit = s.mode === 'karaoke' ? w.i <= cur : (s.mode === 'highlight' || s.mode === 'pop' || s.mode === 'word') && on;
      ctx.fillStyle = lit ? s.highlight : s.color; ctx.fillText(w.text, lx + w.x, y);
    });
  });
  ctx.restore();
}

export const progress01 = (x: number) => clamp(x, 0, 1);
