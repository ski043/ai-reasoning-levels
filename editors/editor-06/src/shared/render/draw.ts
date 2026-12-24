// Drawing helpers shared by items, titles, effects and transitions. All sizes are pixels of the target.
import type { Ctx2D, Picture, RenderEnv, Surface } from './env';
import type { Matrix, Rect } from './matrix';

export const clamp = (x: number, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a || 1e-9)); return t * t * (3 - 2 * t); };
/** For whole pictures that travel: slow, fast, slow. */
export const easeInOut = (t: number) => (1 - Math.cos(Math.PI * clamp(t))) / 2;
/** Almost even, with soft ends: something moves from the first frame to the last. For edges that travel across a picture. */
export const glide = (t: number) => (clamp(t) + easeInOut(t)) / 2;
export const easeOut = (t: number, power = 3) => 1 - (1 - clamp(t)) ** power;
export const easeIn = (t: number, power = 3) => clamp(t) ** power;

/** Repeatable random number 0..1 for whole numbers. */
export function random(n: number, seed = 0): number {
  let h = (Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul((seed | 0) + 0x165667b1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth random movement -1..1 along `t`. */
export function wander(t: number, seed = 0): number {
  const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10);
  return lerp(random(i, seed), random(i + 1, seed), u) * 2 - 1;
}
export function seedOf(text: string): number {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return h;
}

/** Smoothing that fits a scale of at least one half; pictures that get smaller than that go through reduced(). */
export function setSmoothing(ctx: Ctx2D, scale: number) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = scale > 1.3 ? 'high' : 'low';
}

export function fillAll(ctx: Ctx2D, style: string | CanvasGradient, w: number, h: number) {
  ctx.fillStyle = style;
  ctx.fillRect(0, 0, w, h);
}

/** The same picture in a new surface. */
export function copyOf(env: RenderEnv, src: Picture): Surface {
  const s = env.surface(src.width, src.height);
  s.ctx.drawImage(src.image, 0, 0);
  return s;
}

/** Smaller versions of pictures that stay the same for many frames: stills and textures. */
const reductions = new WeakMap<Picture, Surface[]>();
export const keepReductions = (p: Picture) => { if (!reductions.has(p)) reductions.set(p, []); };
/** Before a surface with kept reductions goes back to the pool. */
export function dropReductions(env: RenderEnv, p: Picture) {
  reductions.get(p)?.forEach((s) => env.release(s));
  reductions.delete(p);
}

function half(env: RenderEnv, src: Picture, sides: 'both' | 'width' | 'height' = 'both'): Surface {
  const s = env.surface(sides === 'height' ? src.width : Math.ceil(src.width / 2), sides === 'width' ? src.height : Math.ceil(src.height / 2));
  s.ctx.imageSmoothingQuality = 'low';
  s.ctx.drawImage(src.image, 0, 0, s.width, s.height);
  return s;
}

/**
 * Hands `use` a version of the picture that can be drawn at `scale` (of the original) without skipping pixels. Halving
 * step by step averages all of them; the canvas' own smoothing does that in some browsers and not in others.
 */
export function reduced<T>(env: RenderEnv, src: Picture, scale: number, use: (p: Picture) => T): T {
  const kept = reductions.get(src);
  let now = src, level = 0;
  for (; scale < 0.499 && Math.max(now.width, now.height) > 1; scale *= 2, level++) {
    const next = kept?.[level] ?? half(env, now);
    if (kept) kept[level] = next; else if (now !== src) env.release(now as Surface);
    now = next;
  }
  const result = use(now);
  if (!kept && now !== src) env.release(now as Surface);
  return result;
}

/** Draws the whole picture into a rectangle, at any scale. */
export function drawScaled(env: RenderEnv, ctx: Ctx2D, src: Picture, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / src.width, h / src.height);
  reduced(env, src, scale, (p) => { setSmoothing(ctx, scale); ctx.drawImage(p.image, x, y, w, h); });
}

type Part = [x: number, y: number, w: number, h: number];
const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-3;
/**
 * Draws an upright picture at any place in target pixels, with soft edges where they cut through pixels. Skia on the
 * server leaves those edges hard, so a slow zoom would jump from pixel to pixel: there the picture is drawn a touch
 * larger and cut to size.
 */
export function drawUpright(ctx: Ctx2D, image: CanvasImageSource, part: Part | null, [x, y, w, h]: Part) {
  const draw = (...to: Part) => { if (part) ctx.drawImage(image, ...part, ...to); else ctx.drawImage(image, ...to); };
  if (whole(x) && whole(y) && whole(x + w) && whole(y + h)) { draw(x, y, w, h); return; }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  draw(x - 0.5, y - 0.5, w + 1, h + 1);
  ctx.restore();
}

/** Use a surface for a moment. */
export function withSurface<T>(env: RenderEnv, w: number, h: number, use: (s: Surface) => T): T {
  const s = env.surface(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
  try { return use(s); } finally { env.release(s); }
}

// ---------------------------------------------------------------- blur

/** Gaussian blur of `from` into `to` (same size, no scaling). */
function gaussian(to: Surface, from: Surface, sigma: number) {
  const filters: boolean = 'filter' in to.ctx;
  if (filters) {
    to.ctx.filter = `blur(${sigma}px)`;
    to.ctx.drawImage(from.image, 0, 0);
    to.ctx.filter = 'none';
    return;
  }
  // Safari has no canvas filters: three box blurs come close to a Gaussian.
  const data = from.ctx.getImageData(0, 0, from.width, from.height);
  boxBlur(data.data, from.width, from.height, sigma);
  to.ctx.putImageData(data, 0, 0);
}

function boxBlur(px: Uint8ClampedArray, w: number, h: number, sigma: number) {
  const v = new Float32Array(w * h * 4);
  for (let i = 0; i < v.length; i += 4) { const a = px[i + 3] / 255; v[i] = px[i] * a; v[i + 1] = px[i + 1] * a; v[i + 2] = px[i + 2] * a; v[i + 3] = px[i + 3]; }
  const r = Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma + 1) / 2 - 0.5)), line = new Float32Array(Math.max(w, h));
  const pass = (start: number, step: number, n: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++) line[i] = v[start + i * step];
    for (let i = 0; i < Math.min(r, n); i++) sum += line[i];
    for (let i = 0; i < n; i++) {
      if (i + r < n) sum += line[i + r];
      if (i - r - 1 >= 0) sum -= line[i - r - 1];
      v[start + i * step] = sum / (2 * r + 1);
    }
  };
  for (let k = 0; k < 3; k++) for (let c = 0; c < 4; c++) {
    for (let y = 0; y < h; y++) pass(y * w * 4 + c, 4, w);
    for (let x = 0; x < w; x++) pass(x * 4 + c, w * 4, h);
  }
  for (let i = 0; i < v.length; i += 4) { const a = v[i + 3] / 255 || 1; px[i] = v[i] / a; px[i + 1] = v[i + 1] / a; px[i + 2] = v[i + 2] / a; px[i + 3] = v[i + 3]; }
}

/** How much smaller a picture may get before it is blurred: a power of two that leaves enough blur to hide the scaling. */
const shrinkFor = (sigma: number) => { let k = 1; while (k < 32 && sigma / (k * 2) >= 2.2) k *= 2; return k; };

/** Pixels of the largest stretched picture. */
const MAX_STRETCHED = 1_600_000;

export interface BlurOptions {
  /** Different strength in each direction. */
  sigmaX: number; sigmaY: number;
  /** The picture goes on beyond its edges instead of fading into nothing. */
  extend: boolean;
}

/** Draws `src` blurred into the rectangle 0, 0, w, h of `ctx`. Large blurs are made at a smaller size. */
export function drawBlurred(env: RenderEnv, ctx: Ctx2D, src: Picture, w: number, h: number, sigma: number | BlurOptions, extend = true) {
  const o: BlurOptions = typeof sigma === 'number' ? { sigmaX: sigma, sigmaY: sigma, extend } : sigma;
  if (Math.max(o.sigmaX, o.sigmaY) < 0.3) { drawScaled(env, ctx, src, 0, 0, w, h); return; }
  // The filter blurs both directions alike, so an uneven blur is made by scaling each direction differently: strongly
  // smaller along the blur and, within reason, even larger across it.
  const alongX = o.sigmaX >= o.sigmaY, strong = Math.max(o.sigmaX, o.sigmaY), weak = Math.min(o.sigmaX, o.sigmaY), even = strong === weak;
  const k = shrinkFor(strong), left = strong / k, across = even ? k : Math.max(0.15, (w * h) / k / MAX_STRETCHED, weak / left);
  const [kx, ky] = alongX ? [k, across] : [across, k];
  const sw = Math.max(1, Math.ceil(w / kx)), sh = Math.max(1, Math.ceil(h / ky));
  const small = alongX ? (left * sw * k) / w : (left * sh * k) / h;
  const pad = o.extend ? Math.ceil(small * 3) : 0;
  const a = env.surface(sw + 2 * pad, sh + 2 * pad), b = env.surface(a.width, a.height);
  const fill = (p: Picture) => {
    setSmoothing(a.ctx, 1);
    a.ctx.drawImage(p.image, pad, pad, sw, sh);
    if (pad) extendEdges(a.ctx, p, pad, sw, sh);
  };
  if (even) reduced(env, src, Math.max(sw / src.width, sh / src.height), fill);
  else {
    let now = src;
    while ((alongX ? now.width / 2 : now.height / 2) >= (alongX ? sw : sh)) {
      const next = half(env, now, alongX ? 'width' : 'height');
      if (now !== src) env.release(now as Surface);
      now = next;
    }
    fill(now);
    if (now !== src) env.release(now as Surface);
  }
  gaussian(b, a, small);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(b.image, pad, pad, sw, sh, 0, 0, w, h);
  ctx.restore();
  env.release(a); env.release(b);
}

/** Fills the margin around a picture with its stretched edges. */
function extendEdges(ctx: Ctx2D, src: Picture, pad: number, w: number, h: number) {
  const ex = Math.min(src.width, Math.max(1, src.width / w)), ey = Math.min(src.height, Math.max(1, src.height / h));
  const xs = [[0, ex, 0, pad], [0, src.width, pad, w], [src.width - ex, ex, pad + w, pad]];
  const ys = [[0, ey, 0, pad], [0, src.height, pad, h], [src.height - ey, ey, pad + h, pad]];
  xs.forEach(([sx, sw, dx, dw], i) => ys.forEach(([sy, sh, dy, dh], j) => {
    if (i !== 1 || j !== 1) ctx.drawImage(src.image, sx, sy, sw, sh, dx, dy, dw, dh);
  }));
}

/** A blurred copy of a picture, same size. */
export function blurredCopy(env: RenderEnv, src: Picture, sigma: number | BlurOptions, extend = true): Surface {
  const s = env.surface(src.width, src.height);
  drawBlurred(env, s.ctx, src, s.width, s.height, sigma, extend);
  return s;
}

/**
 * The soft, one-coloured shape behind something: shadows and glows. `paint` draws the thing itself, its target pixels
 * mapped by `base`; `area` is where it may leave marks.
 */
export function drawSoftShape(env: RenderEnv, ctx: Ctx2D, area: Rect, sigma: number, color: string, paint: (ctx: Ctx2D, base: Matrix) => void) {
  const k = shrinkFor(sigma), left = sigma / k, pad = Math.ceil(left * 3) + 1;
  const w = Math.max(1, Math.ceil(area.w / k)) + 2 * pad, h = Math.max(1, Math.ceil(area.h / k)) + 2 * pad;
  const shape = env.surface(w, h);
  const base: Matrix = [1 / k, 0, 0, 1 / k, pad - area.x / k, pad - area.y / k];
  shape.ctx.setTransform(...base);
  paint(shape.ctx, base);
  shape.ctx.setTransform(1, 0, 0, 1, 0, 0);
  shape.ctx.globalAlpha = 1;
  shape.ctx.globalCompositeOperation = 'source-in';
  fillAll(shape.ctx, color, w, h);
  let soft = shape;
  if (left >= 0.3) { soft = env.surface(w, h); gaussian(soft, shape, left); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(soft.image, area.x - pad * k, area.y - pad * k, w * k, h * k);
  if (soft !== shape) env.release(soft);
  env.release(shape);
}

// ---------------------------------------------------------------- textures

const textures = new WeakMap<RenderEnv, Map<string, Surface>>();
/** A surface that is made once per environment and kept. */
export function texture(env: RenderEnv, key: string, w: number, h: number, make: (s: Surface) => void): Surface {
  let all = textures.get(env);
  if (!all) textures.set(env, (all = new Map()));
  let s = all.get(key);
  if (!s) { s = env.surface(w, h); make(s); all.set(key, s); keepReductions(s); }
  return s;
}

/** Grey noise around 50 %, normally distributed, that can be repeated. */
export function noiseTexture(env: RenderEnv): Surface {
  return texture(env, 'noise', 512, 512, (s) => {
    const img = s.ctx.createImageData(512, 512), px = new Uint32Array(img.data.buffer);
    for (let i = 0; i < px.length; i++) {
      const g = random(i, 1) + random(i, 2) + random(i, 3);
      const v = Math.round(clamp(0.5 + (g - 1.5) * 0.62) * 255);
      px[i] = 0xff000000 | (v << 16) | (v << 8) | v;
    }
    s.ctx.putImageData(img, 0, 0);
  });
}

/** Covers w x h with a texture, each of its pixels `scale` large, starting at x, y. */
export function tile(env: RenderEnv, ctx: Ctx2D, t: Surface, scale: number, x: number, y: number, w: number, h: number) {
  const step = t.width * scale, rise = t.height * scale;
  ctx.imageSmoothingQuality = 'low';
  const x0 = -(((x % step) + step) % step), y0 = -(((y % rise) + rise) % rise);
  reduced(env, t, scale, (p) => { for (let v = y0; v < h; v += rise) for (let u = x0; u < w; u += step) ctx.drawImage(p.image, u, v, step, rise); });
}
