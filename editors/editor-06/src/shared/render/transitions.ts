// Transitions between two finished pictures of the main track. Everything is drawn in target pixels.
import type { Transition } from '../types';
import { clamp, drawBlurred, drawScaled, drawUpright, easeIn, easeInOut, easeOut, fillAll, glide, lerp, random, seedOf, smooth, withSurface } from './draw';
import { drawGlitch, drawGrain, drawLight, drawPixelated, drawSmear, curveOf, smearCopies } from './effects';
import { rgba, type Ctx2D, type RenderEnv, type Surface } from './env';
import { choice, color, number, Settings, type ParamDef } from './params';
import { outline, sizeToCover } from './shapes';

export interface TransitionInfo { id: string; name: string; category: string; /** Suggested length in seconds. */ duration: number; params: ParamDef[] }

export interface TransitionRun {
  env: RenderEnv;
  ctx: Ctx2D;
  /** The outgoing and the incoming picture, both opaque and w x h. */
  a: Surface; b: Surface;
  w: number; h: number;
  /** 0..1, never exactly 0 or 1. */
  p: number;
  /** Frames since the start of the transition. */
  k: number;
  /** Pixels per 1/1080 of the picture height. */
  u: number;
  set: Settings;
  seed: number;
}
interface TransitionDef extends TransitionInfo { draw(r: TransitionRun): void }

type Side = 'left' | 'right' | 'up' | 'down';
const SIDES: [string, string][] = [['left', 'To the left'], ['right', 'To the right'], ['up', 'Up'], ['down', 'Down']];
const direction = (value: Side = 'left') => choice('direction', 'Direction', value, SIDES);
const vector = (r: TransitionRun): [number, number] => ({ left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] } as Record<string, [number, number]>)[r.set.str('direction')];
const softness = (value = 25) => number('softness', 'Soft edge', value, 0, 100, 1, '%');

const show = (r: TransitionRun, s: Surface, alpha = 1, x = 0, y = 0) => {
  r.ctx.globalAlpha = alpha;
  r.ctx.drawImage(s.image, x, y);
  r.ctx.globalAlpha = 1;
};
/** Part `p` of the new picture and the rest of the old one, added up. Exact, unlike drawing one over the other. */
function mixed(r: TransitionRun, p: number) {
  const { ctx } = r, part = Math.round(p * 255) / 255;
  ctx.clearRect(0, 0, r.w, r.h);
  ctx.globalCompositeOperation = 'lighter';
  show(r, r.a, 1 - part);
  show(r, r.b, part);
  ctx.globalCompositeOperation = 'source-over';
}

/** Draws a picture scaled around the middle. */
function enlarged(ctx: Ctx2D, s: Surface, scale: number) {
  ctx.save();
  ctx.translate(s.width / 2, s.height / 2);
  ctx.scale(scale, scale);
  ctx.drawImage(s.image, -s.width / 2, -s.height / 2);
  ctx.restore();
}

/** The incoming picture through a soft mask: `mask` paints where it is visible. */
function masked(r: TransitionRun, mask: (ctx: Ctx2D) => void) {
  show(r, r.a);
  withSurface(r.env, r.w, r.h, (s) => {
    mask(s.ctx);
    s.ctx.setTransform(1, 0, 0, 1, 0, 0);
    s.ctx.globalCompositeOperation = 'source-in';
    s.ctx.drawImage(r.b.image, 0, 0);
    r.ctx.drawImage(s.image, 0, 0);
  });
}

type IrisShape = 'ellipse' | 'diamond' | 'heart' | 'star';
/** How far below the middle a shape sits, as a part of its size: hearts and stars look centred then. */
const DROP: Record<IrisShape, number> = { ellipse: 0, diamond: 0, heart: 0.06, star: 0.03 };
/** Size at which a shape just covers the whole picture. */
const fullSize = (type: IrisShape, w: number, h: number) => (type === 'ellipse' ? Math.hypot(w, h) : type === 'diamond' ? w + h : sizeToCover(type, w, h, DROP[type]));

/** The incoming picture grows out of the middle in the shape of an outline. */
function iris(r: TransitionRun, type: IrisShape) {
  const { ctx, w, h } = r, soft = r.set.part('softness') * 0.12 * h;
  const size = glide(r.p) * (fullSize(type, w, h) * 1.01 + 5 * soft), at = h / 2 + size * DROP[type];
  const path = (c: Ctx2D, d: number) => {
    c.beginPath();
    if (type === 'diamond') { c.moveTo(0, -d / 2); c.lineTo(d / 2, 0); c.lineTo(0, d / 2); c.lineTo(-d / 2, 0); c.closePath(); } else outline(c, type, d, d);
  };
  if (soft < 0.5) {
    show(r, r.a);
    ctx.save();
    ctx.translate(w / 2, at);
    path(ctx, size);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clip();
    ctx.drawImage(r.b.image, 0, 0);
    ctx.restore();
    return;
  }
  masked(r, (c) => withSurface(r.env, w, h, (hard) => {
    hard.ctx.translate(w / 2, at);
    hard.ctx.fillStyle = '#fff';
    path(hard.ctx, size);
    hard.ctx.fill();
    drawBlurred(r.env, c, hard, w, h, soft);
  }));
}

/** Both pictures move together; the edge between them sits at `at`. */
function pushed(r: TransitionRun, at: number, gap = 0) {
  const [dx, dy] = vector(r), x = Math.round(dx * at * (r.w + gap)), y = Math.round(dy * at * (r.h + gap));
  show(r, r.a, 1, x, y);
  show(r, r.b, 1, x - dx * (r.w + gap), y - dy * (r.h + gap));
}

function shade(ctx: Ctx2D, x0: number, y0: number, x1: number, y1: number, alpha: number, fill: [number, number, number, number]) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, `rgba(0,0,0,${alpha})`);
  g.addColorStop(0.4, `rgba(0,0,0,${alpha * 0.35})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(...fill);
}

const dip = (r: TransitionRun, tint: string) => {
  const { p } = r;
  show(r, p < 0.5 ? r.a : r.b);
  fillAll(r.ctx, rgba(tint, p < 0.5 ? smooth(0, 0.46, p) : 1 - smooth(0.54, 1, p)), r.w, r.h);
};

/** Motion blur for fast turns and zooms. While they are fast, half the resolution is plenty. */
function smeared(r: TransitionRun, s: Surface, travel: number, move: (c: Ctx2D, i: number) => void, mirror = false) {
  const { env, w, h } = r, copies = smearCopies(travel, r.u);
  if (copies < 6) { r.ctx.clearRect(0, 0, w, h); drawSmear(env, r.ctx, s, w, h, copies, move, mirror); return; }
  withSurface(env, w / 2, h / 2, (small) => withSurface(env, w / 2, h / 2, (half) => {
    drawScaled(env, small.ctx, s, 0, 0, small.width, small.height);
    drawSmear(env, half.ctx, small, small.width, small.height, copies, move, mirror);
    r.ctx.drawImage(half.image, 0, 0, w, h);
  }));
}

/** One zoom that starts in the old picture and ends in the new one, fastest at the cut. */
function zoom(r: TransitionRun, inwards: boolean) {
  const { p } = r, first = p < 0.5, closer = inwards === first;
  const t = first ? easeIn(p * 2, 3) : 1 - easeOut((p - 0.5) * 2, 3), at = closer ? 1 + 1.5 * t : 1 / (1 + 0.8 * t);
  // Copies that are smaller than the frame must not reach its size again, or their edge would show.
  smeared(r, first ? r.a : r.b, 0.11 * t * r.w, (c, i) => { const z = at * (1 + 0.22 * t * (closer ? i : i - 1)); c.scale(z, z); }, !closer);
}

/** Horizontal or vertical swish: the pictures race past with motion blur. */
function whip(r: TransitionRun) {
  const { env, ctx, w, h, p } = r, [dx, dy] = vector(r);
  // Speeds up, races through two mirrored copies, and lands with a tiny overshoot.
  const at = p < 0.5 ? easeIn(p * 2, 3) / 2 : 1 - easeIn((1 - p) * 2, 3) / 2, speed = 1 - Math.abs(2 * p - 1);
  const s = p < 0.5 ? r.a : r.b, off = (p < 0.5 ? at : at - 1) * 1.6;
  withSurface(env, w, h, (strip) => {
    const x = dx * off * w, y = dy * off * h;
    for (let i = -2; i <= 2; i++) {
      const c = strip.ctx;
      c.save();
      c.translate(w / 2 + x + (dx ? i * w : 0), h / 2 + y + (dx ? 0 : i * h));
      c.scale(dx && i % 2 ? -1 : 1, !dx && i % 2 ? -1 : 1);
      c.drawImage(s.image, -w / 2, -h / 2);
      c.restore();
    }
    const blur = 0.075 * speed ** 1.5 * (dx ? w : h);
    drawBlurred(env, ctx, strip, w, h, { sigmaX: dx ? blur : 0.2, sigmaY: dx ? 0.2 : blur, extend: true });
  });
}

const defs: TransitionDef[] = [
  // Soft
  { id: 'dissolve', name: 'Cross dissolve', category: 'Soft', duration: 0.8, params: [], draw: (r) => mixed(r, r.p) },
  { id: 'dip-black', name: 'Dip to black', category: 'Soft', duration: 1, params: [color('color', 'Colour', '#000000')], draw: (r) => dip(r, r.set.str('color')) },
  { id: 'dip-white', name: 'Dip to white', category: 'Soft', duration: 0.8, params: [color('color', 'Colour', '#ffffff')], draw: (r) => dip(r, r.set.str('color')) },
  {
    id: 'blur', name: 'Blur', category: 'Soft', duration: 0.8, params: [],
    draw: (r) => {
      const s = 46 * r.u * (1 - Math.abs(2 * r.p - 1)) ** 1.3;
      drawBlurred(r.env, r.ctx, r.a, r.w, r.h, s);
      r.ctx.globalAlpha = smooth(0.3, 0.7, r.p);
      drawBlurred(r.env, r.ctx, r.b, r.w, r.h, s);
      r.ctx.globalAlpha = 1;
    },
  },
  {
    id: 'luma', name: 'Brightness fade', category: 'Soft', duration: 1.2, params: [],
    draw: (r) => {
      // Bright parts of the new picture come first. The table turns brightness into opacity through a grey mask.
      const { env, w, h, p } = r, sw = Math.max(1, Math.round(w / 2)), sh = Math.max(1, Math.round(h / 2));
      show(r, r.a);
      withSurface(env, sw, sh, (small) => {
        small.ctx.drawImage(r.b.image, 0, 0, sw, sh);
        small.ctx.globalCompositeOperation = 'saturation';
        fillAll(small.ctx, '#808080', sw, sh);
        const edge = lerp(1.35, -0.35, p), step = Math.round(edge * 64) / 64;
        const mask = env.pixels(small, { curve: curveOf(`luma ${step}`, (x) => smooth(step - 0.35, step + 0.35, x)) });
        // White over black with "screen" and "multiply" is the same as an alpha mask for opaque pictures.
        withSurface(env, w, h, (lit) => withSurface(env, w, h, (rest) => {
          lit.ctx.drawImage(mask.image, 0, 0, w, h);
          fillAll(rest.ctx, '#fff', w, h);
          rest.ctx.globalCompositeOperation = 'difference';
          rest.ctx.drawImage(lit.image, 0, 0);
          rest.ctx.globalCompositeOperation = 'multiply';
          rest.ctx.drawImage(r.a.image, 0, 0);
          lit.ctx.globalCompositeOperation = 'multiply';
          lit.ctx.drawImage(r.b.image, 0, 0);
          rest.ctx.globalCompositeOperation = 'lighter';
          rest.ctx.drawImage(lit.image, 0, 0);
          r.ctx.drawImage(rest.image, 0, 0);
        }));
      });
    },
  },
  // A hard cut in the middle; the sound of a transition always blends.
  { id: 'sound', name: 'Sound only', category: 'Soft', duration: 0.2, params: [], draw: (r) => show(r, r.p < 0.5 ? r.a : r.b) },
  // Wipes
  {
    id: 'wipe', name: 'Wipe', category: 'Wipe', duration: 0.7, params: [direction('right'), softness()],
    draw: (r) => {
      const [dx, dy] = vector(r), soft = Math.max(0.0008, r.set.part('softness') * 0.45), at = lerp(-soft, 1, glide(r.p));
      masked(r, (c) => {
        const from = dx < 0 || dy < 0 ? 1 : 0, sign = from ? -1 : 1, e0 = from + sign * at, e1 = from + sign * (at + soft);
        const g = dx ? c.createLinearGradient(e0 * r.w, 0, e1 * r.w, 0) : c.createLinearGradient(0, e0 * r.h, 0, e1 * r.h);
        for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `rgba(0,0,0,${1 - smooth(0, 1, i / 6)})`);
        fillAll(c, g, r.w, r.h);
      });
    },
  },
  {
    id: 'diagonal', name: 'Diagonal wipe', category: 'Wipe', duration: 0.7, params: [choice('corner', 'Starts at', 'top-left', [['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right']]), softness(12)],
    draw: (r) => {
      const corner = r.set.str('corner'), sx = corner.endsWith('left') ? 1 : -1, sy = corner.startsWith('top') ? 1 : -1;
      const soft = Math.max(0.0008, r.set.part('softness') * 0.45), at = lerp(-soft, 1, glide(r.p)), len = (r.w + r.h) / Math.SQRT2;
      masked(r, (c) => {
        const ox = sx > 0 ? 0 : r.w, oy = sy > 0 ? 0 : r.h, k = len / Math.SQRT2;
        const g = c.createLinearGradient(ox + sx * at * k, oy + sy * at * k, ox + sx * (at + soft) * k, oy + sy * (at + soft) * k);
        for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `rgba(0,0,0,${1 - smooth(0, 1, i / 6)})`);
        fillAll(c, g, r.w, r.h);
      });
    },
  },
  {
    id: 'clock', name: 'Clock', category: 'Wipe', duration: 0.9, params: [],
    draw: (r) => {
      const { ctx, w, h } = r;
      show(r, r.a);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.arc(w / 2, h / 2, Math.hypot(w, h), -Math.PI / 2, -Math.PI / 2 + glide(r.p) * 2 * Math.PI);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(r.b.image, 0, 0);
      ctx.restore();
    },
  },
  {
    id: 'blinds', name: 'Blinds', category: 'Wipe', duration: 0.8, params: [number('count', 'Strips', 8, 2, 24), direction('right')],
    draw: (r) => {
      const { ctx, w, h } = r, n = Math.round(r.set.num('count')), [dx, dy] = vector(r);
      show(r, r.a);
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const order = (dx || dy) > 0 ? i : n - 1 - i, t = glide(r.p * 1.6 - (order / (n - 1)) * 0.6), size = (dx ? w : h) / n;
        const from = (dx || dy) > 0 ? i * size : (i + 1) * size - size * t;
        if (dx) ctx.rect(from, 0, size * t + (t === 1 ? 1 : 0), h); else ctx.rect(0, from, w, size * t + (t === 1 ? 1 : 0));
      }
      ctx.clip();
      ctx.drawImage(r.b.image, 0, 0);
      ctx.restore();
    },
  },
  {
    id: 'tiles', name: 'Tiles', category: 'Wipe', duration: 0.9, params: [number('count', 'Tiles across', 12, 4, 32)],
    draw: (r) => {
      const { ctx, w, h } = r, nx = Math.round(r.set.num('count')), size = w / nx, ny = Math.ceil(h / size);
      show(r, r.a);
      ctx.save();
      ctx.beginPath();
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        // There are more tiles in the middle rows of a slope than in the corners; `flow` lets equally many go at any time.
        const slope = (x / (nx - 1) + y / Math.max(1, ny - 1)) / 2, flow = slope < 0.5 ? 2 * slope ** 2 : 1 - 2 * (1 - slope) ** 2;
        const t = easeOut(clamp((r.p - 0.6 * flow - 0.12 * random(y * nx + x, r.seed)) / 0.28), 2);
        if (t > 0) { const s = size * t + (t === 1 ? 0.6 : 0); ctx.rect((x + 0.5) * size - s / 2, (y + 0.5) * size - s / 2, s, s); }
      }
      ctx.clip();
      ctx.drawImage(r.b.image, 0, 0);
      ctx.restore();
    },
  },
  // Move
  {
    id: 'slide', name: 'Slide over', category: 'Move', duration: 0.6, params: [direction()],
    draw: (r) => {
      const { ctx, w, h } = r, [dx, dy] = vector(r), t = easeOut(r.p ** 1.3, 2.5), x = Math.round(-dx * (1 - t) * w), y = Math.round(-dy * (1 - t) * h);
      show(r, r.a, 1, Math.round(dx * t * w * 0.22), Math.round(dy * t * h * 0.22));
      fillAll(ctx, `rgba(0,0,0,${(0.45 * t).toFixed(4)})`, w, h);
      const edge = 70 * r.u;
      if (dx) { const e = dx < 0 ? x : x + w; shade(ctx, e, 0, e + dx * edge, 0, 0.4, [Math.min(e, e + dx * edge), 0, edge, h]); } else { const e = dy < 0 ? y : y + h; shade(ctx, 0, e, 0, e + dy * edge, 0.4, [0, Math.min(e, e + dy * edge), w, edge]); }
      show(r, r.b, 1, x, y);
    },
  },
  { id: 'push', name: 'Push', category: 'Move', duration: 0.6, params: [direction()], draw: (r) => pushed(r, easeInOut(r.p)) },
  {
    id: 'reveal', name: 'Slide away', category: 'Move', duration: 0.6, params: [direction()],
    draw: (r) => {
      const { ctx, w, h } = r, [dx, dy] = vector(r), t = easeInOut(r.p), x = Math.round(dx * t * w), y = Math.round(dy * t * h);
      show(r, r.b, 1, Math.round(-dx * (1 - t) * w * 0.22), Math.round(-dy * (1 - t) * h * 0.22));
      fillAll(ctx, `rgba(0,0,0,${(0.45 * (1 - t)).toFixed(4)})`, w, h);
      const edge = 70 * r.u;
      if (dx) { const e = dx < 0 ? x + w : x; shade(ctx, e, 0, e - dx * edge, 0, 0.4, [Math.min(e, e - dx * edge), 0, edge, h]); } else { const e = dy < 0 ? y + h : y; shade(ctx, 0, e, 0, e - dy * edge, 0.4, [0, Math.min(e, e - dy * edge), w, edge]); }
      show(r, r.a, 1, x, y);
    },
  },
  { id: 'whip', name: 'Whip pan', category: 'Move', duration: 0.5, params: [direction()], draw: whip },
  {
    id: 'doors', name: 'Doors', category: 'Move', duration: 0.8, params: [choice('axis', 'Opens', 'sideways', [['sideways', 'Sideways'], ['upright', 'Up and down']])],
    draw: (r) => {
      const { ctx, w, h } = r, t = easeInOut(r.p), side = r.set.str('axis') === 'sideways';
      enlarged(ctx, r.b, lerp(1.12, 1, easeOut(r.p)));
      fillAll(ctx, `rgba(0,0,0,${(0.5 * (1 - t)).toFixed(4)})`, w, h);
      for (const s of [-1, 1]) {
        const d = Math.round(s * t * (side ? w : h) * 0.5), edge = 50 * r.u;
        if (side) {
          const half = Math.round(w / 2), x = s < 0 ? d : half + d;
          const e = s < 0 ? half + d : x;
          shade(ctx, e, 0, e - s * edge, 0, 0.45, [Math.min(e, e - s * edge), 0, edge, h]);
          ctx.drawImage(r.a.image, s < 0 ? 0 : half, 0, s < 0 ? half : w - half, h, x, 0, s < 0 ? half : w - half, h);
        } else {
          const half = Math.round(h / 2), y = s < 0 ? d : half + d;
          const e = s < 0 ? half + d : y;
          shade(ctx, 0, e, 0, e - s * edge, 0.45, [0, Math.min(e, e - s * edge), w, edge]);
          ctx.drawImage(r.a.image, 0, s < 0 ? 0 : half, w, s < 0 ? half : h - half, 0, y, w, s < 0 ? half : h - half);
        }
      }
    },
  },
  {
    id: 'slices', name: 'Slices', category: 'Move', duration: 0.8, params: [number('count', 'Slices', 7, 2, 20)],
    draw: (r) => {
      const { ctx, w, h } = r, n = Math.round(r.set.num('count'));
      show(r, r.b);
      for (let i = 0; i < n; i++) {
        const x = Math.round((i * w) / n), x1 = Math.round(((i + 1) * w) / n), t = easeInOut(clamp(r.p * 1.5 - (i / n) * 0.5)), y = Math.round((i % 2 ? 1 : -1) * t * h);
        ctx.drawImage(r.a.image, x, 0, x1 - x, h, x, y, x1 - x, h);
      }
    },
  },
  {
    id: 'roll', name: 'Page roll', category: 'Move', duration: 0.9, params: [],
    draw: (r) => {
      // The old picture is rolled up from the right like paper.
      const { ctx, w, h, env } = r, radius = 0.075 * w, edge = lerp(w, -2.4 * radius, glide(r.p));
      show(r, r.b);
      shade(ctx, edge + radius * 0.8, 0, edge + radius * 2.6, 0, 0.5, [edge, 0, radius * 3, h]);
      const flat = Math.max(0, Math.round(edge));
      if (flat > 0) ctx.drawImage(r.a.image, 0, 0, flat, h, 0, 0, flat, h);
      // The roll shows the back of what was lying to its right, bent around a cylinder.
      const n = 36, width = 2 * radius;
      withSurface(env, width, h, (s) => {
        for (let i = 0; i < n; i++) {
          const v0 = i / n, v1 = (i + 1) / n, angle = Math.asin(clamp(2 * v0 - 1, -1, 1)) + Math.PI / 2;
          const sx = clamp(edge + radius * (Math.PI - angle) * 1.0, 0, w - 1);
          s.ctx.drawImage(r.a.image, sx, 0, Math.max(1, (radius * Math.PI) / n), h, v0 * width, 0, (v1 - v0) * width + 0.6, h);
        }
        const g = s.ctx.createLinearGradient(0, 0, width, 0);
        for (const [at, c] of [[0, 'rgba(255,255,255,.5)'], [0.28, 'rgba(255,255,255,.86)'], [0.6, 'rgba(235,235,235,.6)'], [1, 'rgba(40,40,40,.72)']] as const) g.addColorStop(at, c);
        fillAll(s.ctx, g, s.width, h);
        ctx.drawImage(s.image, edge, 0);
      });
    },
  },
  // Zoom and turn
  { id: 'zoom-in', name: 'Zoom in', category: 'Zoom and turn', duration: 0.6, params: [], draw: (r) => zoom(r, true) },
  { id: 'zoom-out', name: 'Zoom out', category: 'Zoom and turn', duration: 0.6, params: [], draw: (r) => zoom(r, false) },
  {
    id: 'fly-through', name: 'Fly through', category: 'Zoom and turn', duration: 0.8, params: [],
    draw: (r) => {
      const t = easeInOut(r.p);
      enlarged(r.ctx, r.b, lerp(1.25, 1, easeOut(r.p)));
      r.ctx.globalAlpha = 1 - smooth(0.25, 0.85, r.p);
      enlarged(r.ctx, r.a, 1 + 1.8 * t ** 1.5);
      r.ctx.globalAlpha = 1;
    },
  },
  {
    id: 'spin', name: 'Spin', category: 'Zoom and turn', duration: 0.6, params: [choice('way', 'Turns', 'right', [['right', 'Clockwise'], ['left', 'Anticlockwise']])],
    draw: (r) => {
      const { p, w, h } = r, first = p < 0.5, s = first ? r.a : r.b, way = r.set.str('way') === 'right' ? 1 : -1;
      const t = first ? easeIn(p * 2, 3) : 1 - easeOut((p - 0.5) * 2, 3), angle = way * (first ? 1 : -1) * t * 1.35;
      // Large enough that no corner is ever empty.
      const cover = (a: number) => Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)) * Math.max(w / h, h / w);
      smeared(r, s, 0.12 * t * Math.hypot(w, h), (c, i) => { const a = angle + way * 0.24 * t * (i - 0.5), z = cover(a); c.rotate(a); c.scale(z, z); });
    },
  },
  {
    id: 'flip', name: 'Turn over', category: 'Zoom and turn', duration: 0.8, params: [],
    draw: (r) => {
      const { ctx, w, h } = r, a = easeInOut(r.p) * Math.PI, front = a < Math.PI / 2, wide = Math.max(0.002, Math.abs(Math.cos(a)));
      fillAll(ctx, '#0b0b0d', w, h);
      const scale = 1 - 0.12 * Math.sin(a), tw = w * scale * wide, th = h * scale;
      drawUpright(ctx, (front ? r.a : r.b).image, null, [(w - tw) / 2, (h - th) / 2, tw, th]);
      fillAll(ctx, `rgba(0,0,0,${(0.55 * (1 - wide)).toFixed(4)})`, w, h);
    },
  },
  // Shapes
  { id: 'circle', name: 'Circle', category: 'Shapes', duration: 0.8, params: [softness(0)], draw: (r) => iris(r, 'ellipse') },
  { id: 'diamond', name: 'Diamond', category: 'Shapes', duration: 0.8, params: [softness(0)], draw: (r) => iris(r, 'diamond') },
  { id: 'heart', name: 'Heart', category: 'Shapes', duration: 0.9, params: [softness(0)], draw: (r) => iris(r, 'heart') },
  { id: 'star', name: 'Star', category: 'Shapes', duration: 0.9, params: [softness(0)], draw: (r) => iris(r, 'star') },
  // Light
  {
    id: 'flash', name: 'Flash', category: 'Light', duration: 0.5, params: [color('color', 'Colour', '#ffffff')],
    draw: (r) => {
      const { p } = r, power = p < 0.38 ? easeIn(p / 0.38, 2) : 1 - easeOut((p - 0.38) / 0.62, 2);
      show(r, p < 0.38 ? r.a : r.b);
      r.ctx.globalCompositeOperation = 'lighter';
      r.ctx.globalAlpha = power * 0.7;
      drawBlurred(r.env, r.ctx, p < 0.38 ? r.a : r.b, r.w, r.h, 30 * r.u);
      r.ctx.globalAlpha = 1;
      r.ctx.globalCompositeOperation = 'source-over';
      fillAll(r.ctx, rgba(r.set.str('color'), power ** 1.4), r.w, r.h);
    },
  },
  {
    id: 'light-leak', name: 'Light leak', category: 'Light', duration: 1.2, params: [color('color', 'Colour', '#ff5a1f')],
    draw: (r) => {
      const power = Math.sin(Math.PI * r.p);
      mixed(r, smooth(0.32, 0.68, r.p));
      drawLight(r.ctx, r.w, r.h, r.p * 3.4 + 1, r.seed & 255, r.set.str('color'), 1.15 * power);
      r.ctx.globalCompositeOperation = 'screen';
      const x = lerp(-0.25, 1.25, r.p) * r.w, g = r.ctx.createRadialGradient(x, r.h * 0.45, 0, x, r.h * 0.45, r.w * 0.5);
      g.addColorStop(0, rgba('#fff1d0', 0.95 * power)); g.addColorStop(0.35, rgba(r.set.str('color'), 0.6 * power)); g.addColorStop(1, rgba(r.set.str('color'), 0));
      fillAll(r.ctx, g, r.w, r.h);
      r.ctx.globalCompositeOperation = 'source-over';
    },
  },
  {
    id: 'film-burn', name: 'Film burn', category: 'Light', duration: 1.1, params: [],
    draw: (r) => {
      const { ctx, env, w, h, p, u } = r, power = Math.sin(Math.PI * clamp(p * 1.05)) ** 1.2;
      mixed(r, smooth(0.42, 0.6, p));
      // Blotches that grow together in the middle and burn out to white.
      const sw = Math.max(1, Math.round(w / 8)), sh = Math.max(1, Math.round(h / 8));
      withSurface(env, sw, sh, (s) => {
        fillAll(s.ctx, '#000', sw, sh);
        // Added up, orange over orange would turn into a hard yellow.
        s.ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < 9; i++) {
          const x = (random(i, r.seed + 1) * 1.3 - 0.15) * sw, y = (random(i, r.seed + 2) * 1.3 - 0.15) * sh, size = (0.16 + 0.34 * random(i, r.seed + 3)) * sw * (0.4 + 1.1 * power);
          const g = s.ctx.createRadialGradient(x, y, 0, x, y, size), a = clamp(power * (0.7 + 0.6 * random(i, r.seed + 4) - 0.25 * random(r.k * 9 + i, 5)));
          g.addColorStop(0, `rgba(255,214,120,${a.toFixed(4)})`); g.addColorStop(0.45, `rgba(255,96,16,${(a * 0.75).toFixed(4)})`); g.addColorStop(1, 'rgba(120,10,0,0)');
          fillAll(s.ctx, g, sw, sh);
        }
        ctx.globalCompositeOperation = 'screen';
        drawBlurred(env, ctx, s, w, h, 14 * u);
        ctx.globalCompositeOperation = 'source-over';
      });
      fillAll(ctx, rgba('#fff4da', smooth(0.25, 0.5, p) * (1 - smooth(0.52, 0.8, p)) * 0.72), w, h);
      drawGrain(env, ctx, w, h, 0.4 * power, 2 * u, r.k);
    },
  },
  // Digital
  {
    id: 'glitch', name: 'Glitch', category: 'Digital', duration: 0.6, params: [],
    draw: (r) => {
      // The new picture breaks through once before it stays. More changes than that are a flicker nobody wants to look at.
      const { p } = r, power = 1 - Math.abs(2 * p - 1), k = Math.floor(r.k / 2) + (r.seed & 511), there = p >= 0.52 || (p >= 0.34 && p < 0.41);
      drawGlitch(r.env, r.ctx, there ? r.b : r.a, 0.25 + power, r.u, k);
    },
  },
  {
    id: 'pixelate', name: 'Pixels', category: 'Digital', duration: 0.7, params: [],
    draw: (r) => {
      const t = 1 - Math.abs(2 * r.p - 1), cell = 2 ** Math.round(lerp(1, 6.6, t) * 2.0001 / 2) * r.u;
      drawPixelated(r.env, r.ctx, r.p < 0.5 ? r.a : r.b, Math.max(1, cell), r.w, r.h);
    },
  },
  {
    id: 'static', name: 'No signal', category: 'Digital', duration: 0.6, params: [],
    draw: (r) => {
      const { ctx, w, h, p, u } = r, t = 1 - Math.abs(2 * p - 1), k = r.k + (r.seed & 255);
      drawGlitch(r.env, ctx, p < 0.5 ? r.a : r.b, 0.3 + 0.5 * t, u, k);
      withSurface(r.env, w, h, (s) => {
        fillAll(s.ctx, '#8a8a8a', w, h);
        drawGrain(r.env, s.ctx, w, h, 1, 2.6 * u, k, 'hard-light');
        const bar = ((r.k * 0.13) % 1.3) * h, g = s.ctx.createLinearGradient(0, bar - 0.2 * h, 0, bar);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.5)');
        s.ctx.fillStyle = g;
        s.ctx.fillRect(0, bar - 0.2 * h, w, 0.2 * h);
        ctx.globalAlpha = smooth(0.15, 0.85, t);
        ctx.drawImage(s.image, 0, 0);
        ctx.globalAlpha = 1;
      });
    },
  },
  {
    id: 'colour-split', name: 'Colour split', category: 'Digital', duration: 0.6, params: [],
    draw: (r) => {
      const t = 1 - Math.abs(2 * r.p - 1), d = Math.round(80 * r.u * t ** 2), s = r.p < 0.5 ? r.a : r.b;
      const apart = r.env.pixels(s, { split: { dx: d, dy: Math.round(d * 0.25) } });
      const z = 1 + 0.1 * t * t;
      r.ctx.save();
      r.ctx.translate(r.w / 2, r.h / 2);
      r.ctx.scale(z, z);
      r.ctx.drawImage(apart.image, -r.w / 2, -r.h / 2);
      r.ctx.restore();
    },
  },
];

export const TRANSITIONS: TransitionInfo[] = defs.map(({ id, name, category, duration, params }) => ({ id, name, category, duration, params }));
const byId = new Map(defs.map((d) => [d.id, d]));

/** Draws a transition over the whole of `ctx`, which is w x h. Unknown types are dissolves. */
export function drawTransition(ctx: Ctx2D, env: RenderEnv, t: Transition, a: Surface, b: Surface, p: number, frame: { k: number; h: number; seed: string }) {
  const d = byId.get(t.type) ?? byId.get('dissolve')!;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingQuality = 'low';
  d.draw({ env, ctx, a, b, w: a.width, h: a.height, p, k: frame.k, u: frame.h / 1080, set: new Settings(d.params, t.params), seed: Math.abs(seedOf(frame.seed)) });
  ctx.restore();
}
