// The effect stack. Each effect takes the item's picture in a surface of its own and returns the changed picture:
// the same surface, or a new one (then the old one is given back by the caller).
import type { Effect } from '../types';
import { tableFor } from './color';
import { blurredCopy, clamp, copyOf, drawBlurred, drawScaled, easeOut, fillAll, lerp, noiseTexture, random, reduced, seedOf, setSmoothing, smooth, texture, tile, wander, withSurface } from './draw';
import { parseHex, rgba, type Ctx2D, type Curve, type Picture, type RenderEnv, type Surface } from './env';
import type { Frame } from './frame';
import { contrast, luma, mix, type Rgb } from './grading';
import { amount, choice, color, number, Settings, type ParamDef } from './params';

export interface EffectInfo { id: string; name: string; category: string; params: ParamDef[] }

export interface EffectRun {
  env: RenderEnv;
  src: Surface;
  set: Settings;
  /** Pixels per 1/1080 of the picture height, so sizes look the same at every resolution. */
  u: number;
  /** Seconds since the start of the item. */
  time: number;
  seed: number;
  /** The picture has no see-through parts. */
  opaque: boolean;
}
interface EffectDef extends EffectInfo {
  apply(r: EffectRun): Surface;
  /** Extra room around the item in pixels. */
  margin?(set: Settings, u: number): number;
}

const TAU = 2 * Math.PI;

// ---------------------------------------------------------------- helpers, also used by transitions

/** Draws over the picture without touching its see-through parts. */
function over(r: EffectRun, draw: (ctx: Ctx2D) => void): Surface {
  const { env, src } = r;
  if (r.opaque) { src.ctx.save(); draw(src.ctx); src.ctx.restore(); return src; }
  const out = copyOf(env, src);
  out.ctx.save();
  draw(out.ctx);
  out.ctx.restore();
  out.ctx.globalCompositeOperation = 'destination-in';
  out.ctx.drawImage(src.image, 0, 0);
  out.ctx.globalCompositeOperation = 'source-over';
  return out;
}

const fresh = (r: EffectRun) => r.env.surface(r.src.width, r.src.height);

function pixelsInto(r: EffectRun, src: Picture, fx: Parameters<RenderEnv['pixels']>[1]): Surface {
  const p = r.env.pixels(src, fx), out = r.env.surface(p.width, p.height);
  out.ctx.drawImage(p.image, 0, 0);
  return out;
}

const curves = new Map<string, Curve>();
export function curveOf(key: string, f: (x: number, channel: number) => number): Curve {
  let c = curves.get(key);
  if (!c) {
    const data = new Uint8Array(768);
    for (let i = 0; i < 768; i++) data[i] = Math.round(clamp(f((i & 255) / 255, i >> 8)) * 255);
    curves.set(key, (c = { key, data }));
    if (curves.size > 64) curves.delete(curves.keys().next().value!);
  }
  return c;
}

/** Large square pixels. */
export function drawPixelated(env: RenderEnv, ctx: Ctx2D, src: Picture, cell: number, w: number, h: number) {
  const nx = Math.max(1, Math.round(w / cell)), ny = Math.max(1, Math.round(h / cell));
  // The average over each whole square keeps them calm when the picture moves.
  const small = env.surface(nx, ny);
  drawScaled(env, small.ctx, src, 0, 0, nx, ny);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small.image, 0, 0, w, h);
  ctx.restore();
  env.release(small);
}

/** Horizontal strips pushed sideways, with separated colours. `k` picks the pattern. */
export function drawGlitch(env: RenderEnv, ctx: Ctx2D, src: Surface, power: number, u: number, k: number) {
  const { width: w, height: h } = src;
  const split = Math.round((3 + 22 * random(k, 1)) * power * u) * (random(k, 2) < 0.5 ? -1 : 1);
  const torn = env.pixels(src, { split: { dx: split, dy: 0 } });
  ctx.drawImage(torn.image, 0, 0);
  const strips = Math.round(3 + 9 * random(k, 3) * power);
  for (let i = 0; i < strips; i++) {
    const y = Math.round(random(k, 10 + i) * h), high = Math.max(1, Math.round((6 + random(k, 40 + i) ** 2 * 150) * u));
    const dx = Math.round((random(k, 70 + i) - 0.5) * 2 * 190 * power * u);
    ctx.drawImage(torn.image, 0, y, w, Math.min(high, h - y), dx, y, w, Math.min(high, h - y));
  }
  if (random(k, 4) < 0.5 * power) {
    const y = Math.round(random(k, 5) * h * 0.9), high = Math.round((10 + 40 * random(k, 6)) * u);
    ctx.save();
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = random(k, 7) < 0.5 ? '#00e5ff' : '#ff2bd1';
    ctx.globalAlpha = 0.8;
    ctx.fillRect(Math.round(random(k, 8) * w * 0.6), y, Math.round((0.15 + 0.35 * random(k, 9)) * w), high);
    ctx.restore();
  }
}

/** Coloured light that falls in from the sides and wanders, as if the camera had been opened for a moment. */
export function drawLight(ctx: Ctx2D, w: number, h: number, t: number, seed: number, tint: string, strength: number) {
  const [r, g, b] = parseHex(tint);
  const hot = `${mix(r, 255, 0.55) | 0},${mix(g, 214, 0.5) | 0},${mix(b, 120, 0.45) | 0}`, rim = `${r},${(g * 0.45) | 0},${(b * 0.8) | 0}`;
  // Middle and radius of each patch, and how bright it is.
  const spots: [number, number, number, number, number][] = [
    [-0.06 + 0.07 * wander(t * 0.5, seed), 0.42 + 0.3 * wander(t * 0.33, seed + 1), 0.4, 1.15, 1],
    [1.05 + 0.06 * wander(t * 0.41, seed + 2), 0.6 + 0.3 * wander(t * 0.29, seed + 3), 0.3, 0.85, 0.8],
    [0.5 + 0.45 * wander(t * 0.23, seed + 4), -0.16, 0.3, 0.42, 0.6],
  ];
  spots.forEach(([x, y, rx, ry, power], i) => {
    const a = strength * power * (0.8 + 0.2 * wander(t * 0.9, seed + 7 + i));
    ctx.save();
    ctx.translate(x * w, y * h);
    ctx.scale(rx * w, ry * h);
    const light = (stops: [number, string, number][]) => {
      const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const [at, c, alpha] of stops) fill.addColorStop(at, `rgba(${c},${clamp(alpha).toFixed(4)})`);
      ctx.fillStyle = fill;
      ctx.fillRect(-1, -1, 2, 2);
    };
    // Film loses its blues where light hits it. Without this step the light turns grey over a blue sky.
    ctx.globalCompositeOperation = 'multiply';
    light([[0, `${r},${g},${b}`, a * 0.4], [0.5, `${r},${g},${b}`, a * 0.25], [1, `${r},${g},${b}`, 0]]);
    ctx.globalCompositeOperation = 'screen';
    light([[0, hot, a * 1.5], [0.3, hot, a * 1.15], [0.55, `${r},${g},${b}`, a * 0.85], [0.78, rim, a * 0.36], [1, rim, 0]]);
    ctx.restore();
  });
}

/** Film grain. `size` in pixels. */
export function drawGrain(env: RenderEnv, ctx: Ctx2D, w: number, h: number, strength: number, size: number, k: number, mode: GlobalCompositeOperation = 'overlay') {
  const noise = noiseTexture(env);
  ctx.save();
  ctx.globalCompositeOperation = mode;
  ctx.globalAlpha = clamp(strength);
  // Whole pixels, so the grain is equally sharp in every frame.
  tile(env, ctx, noise, size, Math.round(random(k, 21) * 512 * size), Math.round(random(k, 22) * 512 * size), w, h);
  ctx.restore();
}

/** Darker (or coloured) corners. */
function drawVignette(ctx: Ctx2D, w: number, h: number, strength: number, size: number, tint: string) {
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(w / 2, h / 2);
  const inner = lerp(0.15, 0.95, size), outer = Math.SQRT2 * lerp(1, 1.12, size);
  const g = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
  for (let i = 0; i <= 8; i++) { const t = i / 8; g.addColorStop(t, rgba(tint, strength * t * t * (3 - 2 * t))); }
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

/** Darkness across the height of one scan line: position, strength. */
const LINE = [[0, 1], [0.35, 0.65], [0.5, 0], [0.85, 0], [1, 1]];
/** The darkness from the top of the first line down to `x` line heights, added up. */
function darkness(x: number): number {
  const part = (end: number) => LINE.slice(1).reduce((sum, [b, vb], i) => {
    const [a, va] = LINE[i], long = clamp(end, a, b) - a;
    return sum + long * (va + ((vb - va) * long) / (b - a) / 2);
  }, 0);
  return Math.floor(x) * part(1) + part(x - Math.floor(x));
}

/** Dark horizontal lines, `step` pixels apart. Every row gets the exact darkness it covers, so all sizes are equally bright. */
function drawLines(ctx: Ctx2D, env: RenderEnv, w: number, h: number, step: number, strength: number, offset = 0) {
  // Lines finer than the pixels of a small preview would beat against them, so they turn into the even grey they average to.
  const clear = smooth(1.2, 2.4, step), even = darkness(1);
  withSurface(env, 1, h, (column) => {
    const rows = column.ctx.createImageData(1, h);
    for (let y = 0; y < h; y++) rows.data[y * 4 + 3] = Math.round(255 * strength * lerp(even, (darkness((y + 1 + offset) / step) - darkness((y + offset) / step)) * step, clear));
    column.ctx.putImageData(rows, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(column.image, 0, 0, w, h);
    ctx.restore();
  });
}

/**
 * Copies needed so that nobody sees single ones, when the edges of the picture travel this many pixels. 255 can be
 * divided by all of these numbers, so the copies add up to exactly one picture.
 */
export const smearCopies = (travel: number, u: number) => { const n = travel / (8 * u); return n <= 3 ? 3 : n <= 5 ? 5 : 15; };

/**
 * Average of copies that drift apart: zoom and spin blur. `move` places one copy, t = 0..1. With `mirror` the picture
 * goes on beyond its edges as its mirror image. `ctx` must be empty.
 */
export function drawSmear(env: RenderEnv, ctx: Ctx2D, src: Picture, w: number, h: number, copies: number, move: (ctx: Ctx2D, t: number) => void, mirror = false) {
  // Adding up equal parts is exact. Blending copy over copy is not: Skia rounds down every time.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 1 / copies;
  withSurface(env, w, h, (layer) => {
    const c = layer.ctx;
    c.imageSmoothingQuality = 'low';
    for (let i = 0; i < copies; i++) {
      c.clearRect(0, 0, layer.width, layer.height);
      c.save();
      c.translate(w / 2, h / 2);
      move(c, i / (copies - 1));
      c.drawImage(src.image, -w / 2, -h / 2, w, h);
      if (mirror) for (const [x, y] of AROUND) {
        c.save(); c.translate(x * w, y * h); c.scale(x ? -1 : 1, y ? -1 : 1); c.drawImage(src.image, -w / 2, -h / 2, w, h); c.restore();
      }
      c.restore();
      ctx.drawImage(layer.image, 0, 0);
    }
  });
  ctx.restore();
}
const AROUND = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];

/** Copies next to each other. */
function drawTiles(env: RenderEnv, ctx: Ctx2D, src: Picture, nx: number, ny: number) {
  // Edges on whole pixels leave no seams.
  const X = (i: number) => Math.round((i * src.width) / nx), Y = (i: number) => Math.round((i * src.height) / ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) drawScaled(env, ctx, src, X(x), Y(y), X(x + 1) - X(x), Y(y + 1) - Y(y));
}

/** Frames of old footage are not in step with ours: textures change this often. */
const ticks = (r: EffectRun, rate: number) => Math.floor(r.time * rate + 1e-4);

// ---------------------------------------------------------------- catalogue

const defs: EffectDef[] = [
  // Blur and focus
  {
    id: 'blur', name: 'Blur', category: 'Focus', params: [amount(30)],
    apply: (r) => blurredCopy(r.env, r.src, r.set.part() ** 1.5 * 64 * r.u, r.opaque),
  },
  {
    id: 'motion-blur', name: 'Motion blur', category: 'Focus',
    params: [amount(40), choice('direction', 'Direction', 'horizontal', [['horizontal', 'Sideways'], ['vertical', 'Up and down']])],
    apply: (r) => {
      const s = r.set.part() ** 1.5 * 150 * r.u, side = r.set.str('direction') === 'horizontal';
      return blurredCopy(r.env, r.src, { sigmaX: side ? s : 0.6 * r.u, sigmaY: side ? 0.6 * r.u : s, extend: r.opaque });
    },
  },
  {
    id: 'zoom-blur', name: 'Zoom blur', category: 'Focus', params: [amount(35)],
    apply: (r) => {
      const { width: w, height: h } = r.src, zoom = 1 + r.set.part() * 0.34, n = zoom < 1.12 ? 3 : 5;
      // A smear of a smear: n x n copies for the price of 2 n.
      const fine = fresh(r), out = fresh(r), last = (n - 1) / n;
      drawSmear(r.env, fine.ctx, r.src, w, h, n, (ctx, t) => { const z = zoom ** ((t * last) / n); ctx.scale(z, z); });
      drawSmear(r.env, out.ctx, fine, w, h, n, (ctx, t) => { const z = zoom ** (t * last); ctx.scale(z, z); });
      r.env.release(fine);
      return out;
    },
  },
  {
    id: 'tilt-shift', name: 'Miniature', category: 'Focus', params: [amount(45), number('position', 'Sharp area', 55, 0, 100, 1, '%'), number('size', 'Height of sharp area', 22, 0, 100, 1, '%')],
    apply: (r) => {
      const { width: w, height: h } = r.src, y = r.set.part('position') * h, half = (r.set.part('size') * h) / 2, soft = h * 0.22;
      const blurred = blurredCopy(r.env, r.src, r.set.part() * 26 * r.u, r.opaque);
      const top = y - half - soft, span = 2 * (half + soft), at = (v: number) => clamp((v - top) / span);
      const g = blurred.ctx.createLinearGradient(0, top, 0, top + span);
      for (const [pos, a] of [[0, 1], [at(y - half - soft / 2), 0.5], [at(y - half), 0], [at(y + half), 0], [at(y + half + soft / 2), 0.5], [1, 1]]) g.addColorStop(pos, `rgba(0,0,0,${a})`);
      blurred.ctx.globalCompositeOperation = 'destination-in';
      fillAll(blurred.ctx, g, w, h);
      r.src.ctx.drawImage(blurred.image, 0, 0);
      r.env.release(blurred);
      return r.src;
    },
  },
  {
    id: 'sharpen', name: 'Sharpen', category: 'Focus', params: [amount(35)],
    // In a small preview one pixel covers more of the picture, so it needs less.
    apply: (r) => pixelsInto(r, r.src, { sharpen: { amount: r.set.part() * 1.6 * Math.min(1, r.u), radius: Math.max(1, Math.round(r.u)) } }),
  },
  {
    id: 'soft-focus', name: 'Soft focus', category: 'Focus', params: [amount(45)],
    apply: (r) => over(r, (ctx) => {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = r.set.part() * 0.55;
      drawBlurred(r.env, ctx, r.src, r.src.width, r.src.height, 14 * r.u);
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = r.set.part() * 0.3;
      drawBlurred(r.env, ctx, r.src, r.src.width, r.src.height, 14 * r.u);
    }),
  },
  // Light
  {
    id: 'glow', name: 'Glow', category: 'Light', params: [amount(50), number('size', 'Size', 40, 5, 100, 1, '%')],
    apply: (r) => {
      const { width: w, height: h } = r.src, sw = Math.max(1, Math.ceil(w / 4)), sh = Math.max(1, Math.ceil(h / 4));
      const small = r.env.surface(sw, sh);
      drawScaled(r.env, small.ctx, r.src, 0, 0, sw, sh);
      const bright = r.env.pixels(small, { curve: curveOf('glow', (x) => clamp((x - 0.42) / 0.5) ** 1.4) });
      r.src.ctx.save();
      r.src.ctx.globalCompositeOperation = 'screen';
      for (const [size, a] of [[1, 0.75], [0.3, 0.55]]) {
        r.src.ctx.globalAlpha = clamp(r.set.part() * 1.3 * a);
        drawBlurred(r.env, r.src.ctx, bright, w, h, r.set.part('size') * size * 90 * r.u, r.opaque);
      }
      r.src.ctx.restore();
      r.env.release(small);
      return r.src;
    },
  },
  {
    id: 'light-leak', name: 'Light leak', category: 'Light', params: [amount(60), color('color', 'Colour', '#ff6a2b'), number('speed', 'Speed', 1, 0, 4, 0.1, 'x')],
    apply: (r) => over(r, (ctx) => drawLight(ctx, r.src.width, r.src.height, r.time * r.set.num('speed'), r.seed & 1023, r.set.str('color'), r.set.part())),
  },
  {
    id: 'vignette', name: 'Vignette', category: 'Light', params: [amount(55), number('size', 'Size of the clear middle', 35, 0, 100, 1, '%'), color('color', 'Colour', '#000000')],
    apply: (r) => over(r, (ctx) => drawVignette(ctx, r.src.width, r.src.height, r.set.part(), r.set.part('size'), r.set.str('color'))),
  },
  {
    id: 'strobe', name: 'Strobe', category: 'Light', params: [amount(80), number('rate', 'Flashes per second', 4, 0.5, 12, 0.5), color('color', 'Colour', '#ffffff')],
    apply: (r) => over(r, (ctx) => {
      const t = r.time * r.set.num('rate'), f = t - Math.floor(t);
      fillAll(ctx, rgba(r.set.str('color'), r.set.part() * Math.max(0, 1 - f * 2.4) ** 2), r.src.width, r.src.height);
    }),
  },
  {
    id: 'neon-edges', name: 'Neon edges', category: 'Light', params: [amount(80), color('color', 'Colour', '#39e6ff')],
    apply: (r) => {
      const { width: w, height: h } = r.src, d = Math.max(1, 3 * r.u), whole = Math.floor(d + 1e-6), rest = d - whole, k = r.set.part();
      const edges = fresh(r);
      fillAll(edges.ctx, '#000', w, h);
      edges.ctx.globalCompositeOperation = 'lighter';
      // Compared with the picture moved by `d`. Between two whole pixels both count in part, so that lines are as wide
      // and as bright as at any other size.
      for (const [by, part] of rest > 0.01 ? [[whole, 1 - rest], [whole + 1, rest]] : [[whole, 1]]) for (const [dx, dy] of [[by, 0], [0, by]]) {
        const one = copyOf(r.env, r.src);
        one.ctx.globalCompositeOperation = 'difference';
        one.ctx.drawImage(r.src.image, dx, dy);
        edges.ctx.globalAlpha = part;
        // Nothing to compare with along the edge.
        edges.ctx.drawImage(one.image, dx, dy, w - dx, h - dy, dx, dy, w - dx, h - dy);
        r.env.release(one);
      }
      const line = pixelsInto(r, edges, { lut: tableFor('edges', (c) => { const v = clamp((Math.max(...c) - 0.07) * 3.2); return [v, v, v]; }) });
      line.ctx.globalCompositeOperation = 'multiply';
      fillAll(line.ctx, r.set.str('color'), w, h);
      const out = over(r, (ctx) => {
        fillAll(ctx, `rgba(4,5,12,${(0.82 * k).toFixed(3)})`, w, h);
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = k;
        ctx.drawImage(line.image, 0, 0);
        drawBlurred(r.env, ctx, line, w, h, 5 * r.u);
        drawBlurred(r.env, ctx, line, w, h, 20 * r.u);
      });
      r.env.release(edges); r.env.release(line);
      return out;
    },
  },
  // Film
  {
    id: 'grain', name: 'Film grain', category: 'Film', params: [amount(35), number('size', 'Grain size', 1.6, 1, 5, 0.1)],
    apply: (r) => over(r, (ctx) => drawGrain(r.env, ctx, r.src.width, r.src.height, r.set.part() * 0.9, r.set.num('size') * r.u, ticks(r, 24) + (r.seed & 255))),
  },
  {
    id: 'old-film', name: 'Old film', category: 'Film', params: [amount(70)],
    apply: (r) => {
      const { width: w, height: h } = r.src, k = ticks(r, 18), p = r.set.part(), { u } = r;
      const toned = pixelsInto(r, r.src, { lut: tableFor(`old-film ${p}`, (c) => { const y = contrast(luma(c), 0.25); return c.map((v, i) => mix(v, 0.05 + y * [0.98, 0.87, 0.69][i], p)) as Rgb; }) });
      const out = over({ ...r, src: toned }, (ctx) => {
        // The film jumps a little in its gate; a copy below hides the gap.
        const jump = Math.round((random(k, 1) < 0.12 ? 9 : 2) * (random(k, 2) - 0.5) * 2 * u * p);
        if (jump) ctx.drawImage(toned.image, 0, jump);
        fillAll(ctx, `rgba(${random(k, 3) < 0.5 ? '0,0,0' : '255,240,210'},${(0.09 * p * random(k, 4)).toFixed(4)})`, w, h);
        drawGrain(r.env, ctx, w, h, 0.5 * p, 2 * u, k);
        for (let i = 0; i < 3; i++) {
          const life = Math.floor(k / 7) * 3 + i;
          if (random(life, 5) > 0.55) continue;
          const x = (random(life, 6) + 0.004 * wander(k * 0.4, life)) * w;
          ctx.fillStyle = `rgba(${random(life, 7) < 0.7 ? '255,250,235' : '20,12,6'},${(0.34 * p).toFixed(3)})`;
          ctx.fillRect(x, 0, Math.max(0.6, 1.4 * u), h);
        }
        const dust = Math.floor(random(k, 8) * 7 * p);
        for (let i = 0; i < dust; i++) {
          ctx.fillStyle = random(k, 30 + i) < 0.6 ? 'rgba(15,10,6,.75)' : 'rgba(255,250,240,.7)';
          ctx.beginPath();
          ctx.ellipse(random(k, 40 + i) * w, random(k, 50 + i) * h, (1 + 5 * random(k, 60 + i) ** 3) * u, (1 + 3 * random(k, 70 + i)) * u, random(k, 80 + i) * TAU, 0, TAU);
          ctx.fill();
        }
        drawVignette(ctx, w, h, 0.62 * p, 0.3, '#0c0602');
      });
      if (out !== toned) r.env.release(toned);
      return out;
    },
  },
  {
    id: 'letterbox', name: 'Cinema bars', category: 'Film', params: [choice('ratio', 'Shape', '2.39', [['2.39', 'Wide screen 2.39:1'], ['2', 'Streaming 2:1'], ['1.85', 'Cinema 1.85:1'], ['1.333', 'Classic 4:3'], ['1', 'Square']]), color('color', 'Colour', '#000000')],
    apply: (r) => over(r, (ctx) => {
      const { width: w, height: h } = r.src, ratio = Number(r.set.str('ratio'));
      ctx.fillStyle = r.set.str('color');
      const bar = Math.round((h - w / ratio) / 2), side = Math.round((w - h * ratio) / 2);
      if (bar > 0) { ctx.fillRect(0, 0, w, bar); ctx.fillRect(0, h - bar, w, bar); }
      if (side > 0) { ctx.fillRect(0, 0, side, h); ctx.fillRect(w - side, 0, side, h); }
    }),
  },
  // Broken signals
  {
    id: 'vhs', name: 'VHS tape', category: 'Retro', params: [amount(60)],
    apply: (r) => {
      const { width: w, height: h } = r.src, { u } = r, p = r.set.part(), k = ticks(r, 25);
      // Colour on tape is much less sharp than brightness, and it lags behind.
      const out = pixelsInto(r, r.src, { split: { dx: Math.round(3.4 * p * u), dy: 0 }, lut: tableFor(`vhs ${p}`, (c) => { const y = luma(c); return c.map((v) => mix(v, 0.055 + 0.9 * (y + (v - y) * 1.18), p)) as Rgb; }) });
      const soft = blurredCopy(r.env, out, { sigmaX: 13 * u, sigmaY: 1.2 * u, extend: true });
      const result = over({ ...r, src: out }, (ctx) => {
        ctx.save();
        ctx.globalCompositeOperation = 'color';
        ctx.globalAlpha = p;
        ctx.drawImage(soft.image, Math.round(6 * u * p), 0);
        ctx.restore();
        // A crease that runs through the picture, and the torn bottom edge.
        const crease = (((r.time * 0.23 + 0.3) % 1.4) - 0.2) * h;
        for (let i = 0; i < 14; i++) {
          const y = Math.round(crease + i * 4 * u), high = Math.max(1, Math.ceil(4 * u)), push = Math.sin((i / 14) * Math.PI) * 26 * u * p * (0.5 + random(k, i));
          if (y >= 0 && y + high < h) ctx.drawImage(soft.image, 0, y, w, high, push, y, w, high);
        }
        const torn = Math.round(24 * u);
        for (let i = 0; i < 6; i++) {
          const y = h - torn + Math.round((i * torn) / 6), high = Math.max(1, Math.ceil(torn / 6));
          ctx.drawImage(soft.image, 0, y, w, Math.min(high, h - y), ((i + 1) * 9 + 24 * random(k, 20 + i)) * u * p, y, w, Math.min(high, h - y));
        }
        drawGrain(r.env, ctx, w, h, 0.42 * p, 1.8 * u, k);
        for (let i = 0; i < 5; i++) {
          if (random(k, 60 + i) > 0.35 * p) continue;
          const y = random(k, 70 + i) * h, x = random(k, 80 + i) * w;
          const g = ctx.createLinearGradient(x, 0, x + 190 * u, 0);
          g.addColorStop(0, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, 190 * u, Math.max(1, 1.8 * u));
        }
        drawLines(ctx, r.env, w, h, 4.5 * u, 0.2 * p);
      });
      r.env.release(soft);
      if (result !== out) r.env.release(out);
      return result;
    },
  },
  {
    id: 'scanlines', name: 'Scan lines', category: 'Retro', params: [amount(45), number('size', 'Line height', 6, 2, 24, 1)],
    apply: (r) => over(r, (ctx) => drawLines(ctx, r.env, r.src.width, r.src.height, r.set.num('size') * r.u, r.set.part(), r.time * 12 * r.u)),
  },
  {
    id: 'rgb-split', name: 'Colour split', category: 'Retro', params: [amount(30), number('angle', 'Angle', 0, -180, 180, 1, '°')],
    apply: (r) => {
      const d = r.set.part() * 46 * r.u, a = (r.set.num('angle') * Math.PI) / 180;
      return pixelsInto(r, r.src, { split: { dx: Math.cos(a) * d, dy: Math.sin(a) * d } });
    },
  },
  {
    id: 'glitch', name: 'Glitch', category: 'Retro', params: [amount(60), number('rate', 'How often', 55, 5, 100, 1, '%')],
    apply: (r) => {
      const k = ticks(r, 14) + (r.seed & 1023);
      // Bursts of a few frames with quiet in between.
      if (random(Math.floor(k / 4), 90) > r.set.part('rate')) return r.src;
      const out = fresh(r);
      drawGlitch(r.env, out.ctx, r.src, r.set.part() * lerp(0.4, 1, random(k, 91)), r.u, k);
      return out;
    },
  },
  {
    id: 'pixelate', name: 'Pixels', category: 'Retro', params: [number('size', 'Pixel size', 18, 2, 120, 1)],
    apply: (r) => { const out = fresh(r); drawPixelated(r.env, out.ctx, r.src, r.set.num('size') * r.u, out.width, out.height); return out; },
  },
  // Colour
  {
    id: 'mono', name: 'Black and white', category: 'Colour', params: [amount(100), number('contrast', 'Contrast', 20, -100, 100)],
    apply: (r) => { const p = r.set.part(), k = r.set.part('contrast'); return pixelsInto(r, r.src, { lut: tableFor(`mono ${p} ${k}`, (c) => { const y = contrast(luma(c), k); return c.map((v) => mix(v, y, p)) as Rgb; }) }); },
  },
  {
    id: 'duotone', name: 'Two colours', category: 'Colour', params: [amount(100), color('dark', 'Dark parts', '#1b1464'), color('light', 'Bright parts', '#ff8fa3')],
    apply: (r) => {
      const p = r.set.part(), d = r.set.str('dark'), l = r.set.str('light'), a = parseHex(d), b = parseHex(l);
      return pixelsInto(r, r.src, { lut: tableFor(`duotone ${p} ${d} ${l}`, (c) => { const y = clamp(contrast(luma(c), 0.3)); return c.map((v, i) => mix(v, mix(a[i], b[i], y) / 255, p)) as Rgb; }) });
    },
  },
  {
    id: 'posterise', name: 'Few colours', category: 'Colour', params: [number('levels', 'Steps', 4, 2, 12)],
    apply: (r) => {
      // Steps of brightness only: steps of red, green and blue would each break at another place, into loud colours.
      const n = Math.round(r.set.num('levels')) - 1, calm = blurredCopy(r.env, r.src, 1.6 * r.u, r.opaque);
      const out = pixelsInto(r, calm, { lut: tableFor(`steps ${n}`, (c) => { const y = luma(c), flat = lerp(0.07, 0.97, Math.min(n, Math.floor(y * (n + 1))) / n); return c.map((v) => flat + (v - y) * 1.35) as Rgb; }) });
      r.env.release(calm);
      return out;
    },
  },
  {
    id: 'invert', name: 'Negative', category: 'Colour', params: [amount(100)],
    apply: (r) => { const p = r.set.part(); return pixelsInto(r, r.src, { curve: curveOf(`invert ${p}`, (x) => mix(x, 1 - x, p)) }); },
  },
  {
    id: 'stencil', name: 'Stencil', category: 'Colour', params: [number('level', 'Level', 50, 5, 95, 1, '%'), color('dark', 'Dark parts', '#141414'), color('light', 'Bright parts', '#f5f0e6')],
    apply: (r) => {
      const at = r.set.part('level'), d = r.set.str('dark'), l = r.set.str('light'), a = parseHex(d), b = parseHex(l), { env, src } = r;
      const grey = pixelsInto(r, src, { lut: tableFor('grey', (c) => { const y = luma(c); return [y, y, y]; }) });
      const calm = blurredCopy(env, grey, 1.4 * r.u, r.opaque);
      const curve = curveOf(`stencil ${at} ${d} ${l}`, (x, c) => mix(a[c], b[c], clamp((x - at) * 14 + 0.5)) / 255);
      const out = pixelsInto(r, calm, { curve });
      env.release(grey); env.release(calm);
      return out;
    },
  },
  {
    id: 'comic', name: 'Comic dots', category: 'Colour', params: [amount(80), number('size', 'Dot size', 9, 4, 30)],
    apply: (r) => {
      const { env, src } = r, { width: w, height: h } = src;
      // Dots in whole pixels, or they would beat against the pixels of a small preview. Two dots per square make a
      // screen at 45 degrees.
      const cell = Math.max(4, 2 * Math.round((r.set.num('size') * r.u) / Math.SQRT2)), n = cell * Math.ceil(256 / cell);
      const dots = texture(env, `dots ${cell}`, n, n, (s) => {
        const img = s.ctx.createImageData(n, n);
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
          const v = 0.5 + 0.25 * (Math.cos(((x + y + 1) / cell) * TAU) + Math.cos(((x - y) / cell) * TAU)), i = (y * n + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(v * 255); img.data[i + 3] = 255;
        }
        s.ctx.putImageData(img, 0, 0);
      });
      // Print is brighter and more colourful than film; without this, dark pictures would be nothing but black dots.
      const screen = pixelsInto(r, src, { lut: tableFor('comic', (c) => { const y = luma(c), light = y ** 0.7; return c.map((v) => light + (v - y) * 1.4) as Rgb; }) });
      screen.ctx.globalAlpha = 0.5;
      tile(env, screen.ctx, dots, 1, 0, 0, w, h);
      // The few steps inside a very small dot must not turn into wrong colours.
      const hardness = clamp(cell / 12, 0.4) * 7;
      const hard = env.pixels(screen, { curve: curveOf(`comic ${hardness}`, (x) => (x - 0.5) * hardness + 0.5) });
      const out = over(r, (ctx) => { ctx.globalAlpha = r.set.part(); ctx.drawImage(hard.image, 0, 0); });
      env.release(screen);
      return out;
    },
  },
  // Movement
  {
    id: 'shake', name: 'Camera shake', category: 'Movement', params: [amount(35), number('speed', 'Speed', 1, 0.2, 4, 0.1, 'x')],
    apply: (r) => {
      const { width: w, height: h } = r.src, p = r.set.part(), t = r.time * 7 * r.set.num('speed'), s = r.seed & 1023;
      const reach = 0.05 * p, out = fresh(r);
      const slow = (i: number) => wander(t, s + i) * 0.7 + wander(t * 2.3, s + i + 10) * 0.3;
      out.ctx.translate(w / 2 + slow(1) * reach * w * 0.7, h / 2 + slow(2) * reach * h);
      out.ctx.rotate((slow(3) * 1.6 * p * Math.PI) / 180);
      const zoom = 1 + 2 * reach + 0.05 * p;
      out.ctx.scale(zoom, zoom);
      out.ctx.drawImage(r.src.image, -w / 2, -h / 2);
      return out;
    },
  },
  {
    id: 'zoom-pulse', name: 'Zoom pulse', category: 'Movement', params: [amount(40), number('bpm', 'Beats per minute', 120, 30, 240)],
    apply: (r) => {
      const { width: w, height: h } = r.src, t = (r.time * r.set.num('bpm')) / 60, f = t - Math.floor(t);
      const zoom = 1 + 0.22 * r.set.part() * (1 - easeOut(f, 3)) * clamp(f * 14), out = fresh(r);
      out.ctx.translate(w / 2, h / 2);
      out.ctx.scale(zoom, zoom);
      out.ctx.drawImage(r.src.image, -w / 2, -h / 2);
      return out;
    },
  },
  {
    id: 'wave', name: 'Under water', category: 'Movement', params: [amount(35), number('speed', 'Speed', 1, 0, 4, 0.1, 'x')],
    apply: (r) => {
      const { width: w, height: h } = r.src, p = r.set.part() * 15 * r.u, out = fresh(r), strip = Math.max(1, Math.round(2 * r.u)), t = r.time * r.set.num('speed');
      // Slightly wider than the picture, so the edges never show.
      const wide = w + 2.6 * p;
      for (let y = 0; y < h; y += strip) {
        const dx = p * (Math.sin((y / h) * 15 + t * 3.1) * 0.8 + Math.sin((y / h) * 34 - t * 4.3) * 0.35);
        out.ctx.drawImage(r.src.image, 0, y, w, Math.min(strip, h - y), dx - 1.3 * p, y, wide, Math.min(strip, h - y));
      }
      return out;
    },
  },
  // Shape of the picture
  {
    id: 'mirror', name: 'Mirror', category: 'Arrange', params: [choice('side', 'Keep', 'left', [['left', 'Left half'], ['right', 'Right half'], ['top', 'Upper half'], ['bottom', 'Lower half']])],
    apply: (r) => {
      const { width: w, height: h } = r.src, side = r.set.str('side'), out = copyOf(r.env, r.src), hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
      const upright = side === 'left' || side === 'right';
      out.ctx.translate(upright ? w : 0, upright ? 0 : h);
      out.ctx.scale(upright ? -1 : 1, upright ? 1 : -1);
      const [x, y, sw, sh] = side === 'left' ? [0, 0, hw, h] : side === 'right' ? [w - hw, 0, hw, h] : side === 'top' ? [0, 0, w, hh] : [0, h - hh, w, hh];
      out.ctx.clearRect(x, y, sw, sh);
      out.ctx.drawImage(r.src.image, x, y, sw, sh, x, y, sw, sh);
      return out;
    },
  },
  {
    id: 'kaleidoscope', name: 'Kaleidoscope', category: 'Arrange', params: [number('tiles', 'Tiles', 4, 2, 12, 2), number('turn', 'Turn', 6, -60, 60, 1, '°/s')],
    apply: (r) => {
      const { width: w, height: h } = r.src, n = 2 * Math.round(r.set.num('tiles') / 2), a = (r.time * r.set.num('turn') * Math.PI) / 180;
      // A slowly turning piece from the middle, mirrored across the picture.
      const piece = r.env.surface(Math.ceil((2 * w) / n), Math.ceil((2 * h) / n)), out = fresh(r);
      const cover = 1.25 * Math.max(piece.width / w, piece.height / h) + (0.6 * Math.abs(Math.sin(a)) * Math.max(piece.width, piece.height)) / Math.min(w, h);
      setSmoothing(piece.ctx, cover);
      piece.ctx.translate(piece.width / 2, piece.height / 2);
      piece.ctx.rotate(a);
      piece.ctx.scale(cover, cover);
      reduced(r.env, r.src, cover, (p) => piece.ctx.drawImage(p.image, -w / 2, -h / 2, w, h));
      const pattern = r.env.surface(piece.width * 2, piece.height * 2);
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        pattern.ctx.setTransform(sx, 0, 0, sy, piece.width, piece.height);
        pattern.ctx.drawImage(piece.image, 0, 0);
      }
      const pw = (4 * w) / n, ph = (4 * h) / n;
      out.ctx.imageSmoothingQuality = 'low';
      for (let y = h / 2 - ph / 2 - Math.ceil(n / 4) * ph; y < h; y += ph) for (let x = w / 2 - pw / 2 - Math.ceil(n / 4) * pw; x < w; x += pw) {
        const [x0, x1, y0, y1] = [x, x + pw, y, y + ph].map(Math.round);
        if (x1 > 0 && y1 > 0) out.ctx.drawImage(pattern.image, x0, y0, x1 - x0, y1 - y0);
      }
      r.env.release(piece); r.env.release(pattern);
      return out;
    },
  },
  {
    id: 'tiles', name: 'Many of them', category: 'Arrange', params: [number('columns', 'Columns', 2, 1, 6), number('rows', 'Rows', 2, 1, 6)],
    apply: (r) => { const out = fresh(r); drawTiles(r.env, out.ctx, r.src, Math.round(r.set.num('columns')), Math.round(r.set.num('rows'))); return out; },
  },
  {
    id: 'outline', name: 'Sticker outline', category: 'Arrange', params: [number('width', 'Width', 10, 1, 40), color('color', 'Colour', '#ffffff')],
    margin: (set, u) => set.num('width') * u + 2,
    apply: (r) => {
      const { width: w, height: h } = r.src, d = r.set.num('width') * r.u, out = fresh(r), n = Math.max(16, Math.ceil(d * 2.4));
      for (let i = 0; i < n; i++) out.ctx.drawImage(r.src.image, Math.cos((i / n) * TAU) * d, Math.sin((i / n) * TAU) * d);
      if (d > 6) for (let i = 0; i < 12; i++) out.ctx.drawImage(r.src.image, Math.cos((i / 12) * TAU) * d * 0.5, Math.sin((i / 12) * TAU) * d * 0.5);
      out.ctx.globalCompositeOperation = 'source-in';
      fillAll(out.ctx, r.set.str('color'), w, h);
      out.ctx.globalCompositeOperation = 'source-over';
      out.ctx.drawImage(r.src.image, 0, 0);
      return out;
    },
  },
];

export const EFFECTS: EffectInfo[] = defs.map(({ id, name, category, params }) => ({ id, name, category, params }));
const byId = new Map(defs.map((d) => [d.id, d]));

export const activeEffects = (list: Effect[] | undefined) => (list ?? []).filter((e) => e.enabled !== false && byId.has(e.type));

/** Room the effects need around the item, in target pixels. */
export const effectMargin = (list: Effect[], u: number) => list.reduce((m, e) => { const d = byId.get(e.type)!; return Math.max(m, d.margin?.(new Settings(d.params, e.params), u) ?? 0); }, 0);

/** Runs the stack on `src`, which is used up. The caller owns the result. */
export function applyEffects(f: Frame, src: Surface, list: Effect[], at: { local: number; opaque: boolean }): Surface {
  let now = src;
  for (const e of list) {
    const d = byId.get(e.type)!;
    const next = d.apply({
      env: f.env, src: now, set: new Settings(d.params, e.params), u: f.h / 1080, time: Math.max(0, at.local),
      seed: Math.abs(seedOf(e.id)), opaque: at.opaque,
    });
    if (next !== now) f.env.release(now);
    now = next;
  }
  return now;
}
