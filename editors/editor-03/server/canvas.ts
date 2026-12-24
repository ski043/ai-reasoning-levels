import { createCanvas, GlobalFonts, ImageData } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
import { faceName, setFonts, type FontFamily } from '../shared/text.ts';
import type { Env, Surface } from '../shared/scene.ts';

export const FONT_DIR = path.join(import.meta.dirname, '..', 'assets', 'fonts');
export function loadFonts() {
  const fonts: FontFamily[] = JSON.parse(fs.readFileSync(path.join(FONT_DIR, 'fonts.json'), 'utf8'));
  for (const f of fonts) for (const x of f.faces) GlobalFonts.registerFromPath(path.join(FONT_DIR, x.file), faceName(f.id, x));
  setFonts(fonts);
}
export function makeSurface(w: number, h: number): Surface { const canvas = createCanvas(w, h), ctx = canvas.getContext('2d') as any; likeBrowser(ctx); return { canvas, ctx }; }

const EMOJI = /(?:\p{Emoji_Presentation}|\p{Emoji}\uFE0F|\p{Extended_Pictographic})(?:[\u200D\uFE0F\u20E3\u{1F3FB}-\u{1F3FF}]|(?<=\u200D)\p{Extended_Pictographic}|\p{Regional_Indicator})*/u;
/** This canvas puts Apple's emoji 12% of the font size higher than browsers do. */
function likeBrowser(ctx: any) {
  if (process.platform !== 'darwin') return; const measure = ctx.measureText.bind(ctx), size = () => parseFloat(/([\d.]+)px/.exec(ctx.font)?.[1] ?? '0');
  for (const k of ['fillText', 'strokeText'] as const) {
    const draw = ctx[k].bind(ctx);
    ctx[k] = (text: string, x: number, y: number) => { if (!EMOJI.test(text) || ctx.textAlign === 'center') return draw(text, x, EMOJI.test(text) ? y + size() * 0.122 : y); let pre = 0, rest = text; const w0 = measure('').width; for (;;) { const m = EMOJI.exec(rest); if (!m) { if (rest) draw(rest, x + pre, y); return; } const a = rest.slice(0, m.index); if (a) { draw(a, x + pre, y); pre += measure(a).width - w0; } draw(m[0], x + pre, y + size() * 0.122); pre += measure(m[0]).width - w0; rest = rest.slice(m.index + m[0].length); } };
  }
  ctx.measureText = (t: string) => { const m = measure(t); if (!t || t.replace(EMOJI, '') !== '') return m; const px = size(); return { width: m.width, actualBoundingBoxAscent: px * 0.878, actualBoundingBoxDescent: px * 0.122, actualBoundingBoxLeft: m.actualBoundingBoxLeft, actualBoundingBoxRight: m.actualBoundingBoxRight }; };
}
export function makeEnv(): Env {
  const cache = new Map<string, Surface & { w: number; h: number }>();
  return { surface(key, w, h) { let s = cache.get(key); if (!s || s.w !== w || s.h !== h) { s = { ...makeSurface(w, h), w, h }; cache.set(key, s); } return s; } };
}
export function putPixels(s: Surface, buf: Buffer, w: number, h: number) {
  s.ctx.putImageData(new ImageData(new Uint8ClampedArray(buf.buffer as ArrayBuffer, buf.byteOffset, w * h * 4), w, h) as any, 0, 0);
}
