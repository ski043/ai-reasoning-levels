// Draws one finished frame.
import { propAt, requestsOf, sceneAt, type ActiveItem, type CompiledProject } from '../timing';
import type { Clip, Mask, Overlay, VisualProps } from '../types';
import { pictureMotion, still, type PictureMotion } from './anims';
import { colorTable } from './color';
import { clamp, copyOf, drawBlurred, drawScaled, drawSoftShape, drawUpright, dropReductions, keepReductions, lerp, reduced, setSmoothing } from './draw';
import { activeEffects, applyEffects, drawPixelated, effectMargin } from './effects';
import { rgba, type Ctx2D, type Picture, type PixelFx, type RenderEnv, type Surface } from './env';
import type { Frame } from './frame';
import { boundsOf, grow, isUpright, multiply, pixelRect, place, type Matrix, type Rect } from './matrix';
import { naturalSize, placeItem, snapLength, standsStill, type Placement } from './placement';
import { drawShape, outline, shapeBounds } from './shapes';
import { blurSigma, drawTitle, sweepTitles } from './titles';
import { drawTransition } from './transitions';

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
let serial = 0;

/** Draws output frame `n` over the whole of `ctx`, which is size.width x size.height pixels. */
export function renderFrame(ctx: Ctx2D, cp: CompiledProject, n: number, env: RenderEnv, size: { width: number; height: number }): void {
  const { width: W, height: H } = cp.project;
  const f: Frame = { env, cp, n, serial: ++serial, W, H, w: size.width, h: size.height, base: [size.width / W, 0, 0, size.height / H, 0, 0] };
  const scene = sceneAt(cp, n, env.media), { main } = scene;
  ctx.save();
  reset(ctx);
  if (main.type === 'transition') {
    const from = env.surface(f.w, f.h), to = env.surface(f.w, f.h);
    clear(f, from.ctx); clear(f, to.ctx);
    if (main.from) drawMain(f, from.ctx, main.from);
    drawMain(f, to.ctx, main.to);
    const w = cp.transitions.find((t) => t.to === main.to.item)!;
    drawTransition(ctx, env, main.transition, from, to, main.progress, { k: n - w.f0, h: f.h, seed: main.to.item.id });
    env.release(from); env.release(to);
  } else {
    clear(f, ctx);
    if (main.type === 'clip') drawMain(f, ctx, main.clip);
  }
  for (const u of scene.upper) {
    if (u.kind === 'title') drawTitle(f, ctx, u.active);
    else if (u.active.item.kind === 'blur') drawHidden(f, ctx, u.active);
    else drawOverlay(f, ctx, u.active);
  }
  sweepTitles(f);
  ctx.restore();
}

function reset(ctx: Ctx2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
const backgroundOf = (f: Frame) => f.cp.project.background ?? '#000000';
function clear(f: Frame, ctx: Ctx2D) {
  ctx.fillStyle = rgba(backgroundOf(f), 1);
  ctx.fillRect(0, 0, f.w, f.h);
}

// ---------------------------------------------------------------- sources

/** What an item shows inside its box. */
interface Source {
  /** null for shapes, which are drawn directly. */
  picture: Picture | null;
  natural: { width: number; height: number } | null;
  /** No see-through parts. */
  opaque: boolean;
}

/** Gets what a video or an image shows now and hands it to `use`. Nothing happens while there is no picture. */
function withMedia(f: Frame, a: ActiveItem<Clip | Overlay>, use: (source: Source) => void): void {
  const m = a.item.mediaId ? f.env.media(a.item.mediaId) : undefined;
  if (!m || m.type === 'audio') return;
  const [due, next] = requestsOf(a, m.type), first = f.env.picture(due), second = next && first ? f.env.picture(next) : null;
  if (!first) return;
  const holey = m.type === 'video' && !!(m as { alpha?: boolean }).alpha, mix = second ? mixed(f.env, first, second, next.mix!, holey) : null, picture = mix ?? first;
  if (m.type === 'image') keepReductions(picture);
  const natural = naturalSize(a.item, f.env.media) ?? picture;
  const seeThrough = !!a.item.chroma || holey || (m.type === 'image' && hasHoles(f.env, picture));
  use({ picture: recoloured(f, a.item, picture, m.type === 'image'), natural, opaque: !seeThrough });
  if (mix) f.env.release(mix);
}

/** Two pictures of one shot in one, for smooth slow motion. `part`: how much of the second is seen. */
function mixed(env: RenderEnv, first: Picture, second: Picture, part: number, holey: boolean): Surface {
  const s = env.surface(first.width, first.height), { ctx } = s;
  // What has see-through parts is added up: laid over each other, both pictures would show there in full.
  if (holey) ctx.globalAlpha = 1 - part;
  ctx.drawImage(first.image, 0, 0, s.width, s.height);
  if (holey) ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = part;
  ctx.drawImage(second.image, 0, 0, s.width, s.height);
  reset(ctx);
  return s;
}

const holes = new WeakMap<Picture, boolean>();
/** Whether a still picture has see-through parts. Looks at a tiny copy, once per picture. */
function hasHoles(env: RenderEnv, picture: Picture): boolean {
  let found = holes.get(picture);
  if (found == null) {
    const n = 48, s = env.surface(n, n);
    drawScaled(env, s.ctx, picture, 0, 0, n, n);
    found = s.ctx.getImageData(0, 0, n, n).data.some((v, i) => i % 4 === 3 && v < 253);
    env.release(s);
    holes.set(picture, found);
  }
  return found;
}

/** Changed still pictures, so that they are only worked on once. */
const stills = new WeakMap<RenderEnv, WeakMap<Picture, { key: string; surface: Surface }>>();

function recoloured(f: Frame, item: VisualProps, picture: Picture, isStill: boolean): Picture {
  const lut = colorTable(item, f.cp.project, f.env.draft);
  if (!lut && !item.chroma) return picture;
  const fx: PixelFx = { chroma: item.chroma, lut: lut ?? undefined };
  if (!isStill) return f.env.pixels(picture, fx);
  let kept = stills.get(f.env);
  if (!kept) stills.set(f.env, (kept = new WeakMap()));
  const key = `${lut?.key}|${JSON.stringify(item.chroma)}`, old = kept.get(picture);
  if (old?.key === key) return old.surface;
  if (old) { dropReductions(f.env, old.surface); f.env.release(old.surface); }
  const surface = copyOf(f.env, f.env.pixels(picture, fx));
  keepReductions(surface);
  kept.set(picture, { key, surface });
  return surface;
}

// ---------------------------------------------------------------- main track

const drawMain = (f: Frame, ctx: Ctx2D, a: ActiveItem<Clip>) => withMedia(f, a, (source) => drawClip(f, ctx, a, source));

function drawClip(f: Frame, ctx: Ctx2D, a: ActiveItem<Clip>, source: Source) {
  const covers = source.opaque && fillsFrame(f, a, source);
  const backdrop = a.item.backdrop && !covers ? a.item.backdrop : null;
  if (!backdrop) { drawVisual(f, ctx, a, source, a.fade, false); return; }
  if (backdrop.type === 'color') { ctx.fillStyle = rgba(backdrop.color, 1); ctx.fillRect(0, 0, f.w, f.h); } else {
    drawBackdrop(f, ctx, a, source, backdrop.amount);
  }
  drawVisual(f, ctx, a, source, 1, false);
  // Clip and backdrop fade as one picture.
  if (a.fade < 1) { reset(ctx); ctx.fillStyle = rgba(backgroundOf(f), 1 - a.fade); ctx.fillRect(0, 0, f.w, f.h); }
}

function fillsFrame(f: Frame, a: ActiveItem<Clip>, source: Source): boolean {
  const it = a.item;
  if (!standsStill(it) || it.animIn || it.animOut || it.mask || it.radius || it.rotation || (it.opacity ?? 1) < 1 || it.effects?.length || it.keyframes?.opacity) return false;
  const p = placeItem(it, a.local, source.natural, f.W, f.H);
  return p.x - p.w / 2 <= 0.5 && p.y - p.h / 2 <= 0.5 && p.x + p.w / 2 >= f.W - 0.5 && p.y + p.h / 2 >= f.H - 0.5;
}

/** What the clip shows, enlarged and blurred, behind a clip that leaves room. */
function drawBackdrop(f: Frame, ctx: Ctx2D, a: ActiveItem<Clip>, source: Source, amount: number) {
  const k = 4, w = Math.ceil(f.w / k), h = Math.ceil(f.h / k), small = f.env.surface(w, h), picture = source.picture!;
  const { crop } = placeItem(a.item, a.local, source.natural, f.W, f.H), cw = crop.w * picture.width, ch = crop.h * picture.height;
  const zoom = Math.max(w / cw, h / ch) * 1.04, pw = cw * zoom, ph = ch * zoom;
  drawPicture(f.env, small.ctx, [1, 0, 0, 1, w / 2, h / 2], picture, crop, { x: -pw / 2, y: -ph / 2, w: pw, h: ph }, [a.item.flipX ? -1 : 1, a.item.flipY ? -1 : 1]);
  reset(small.ctx);
  reset(ctx);
  drawBlurred(f.env, ctx, small, f.w, f.h, lerp(0.008, 0.06, clamp(amount)) * f.h);
  f.env.release(small);
  ctx.fillStyle = 'rgba(0,0,0,.14)';
  ctx.fillRect(0, 0, f.w, f.h);
}

// ---------------------------------------------------------------- upper tracks

function drawOverlay(f: Frame, ctx: Ctx2D, a: ActiveItem<Overlay>) {
  const it = a.item;
  if (it.kind === 'media') {
    withMedia(f, a, (source) => drawVisual(f, ctx, a, source, a.fade, true));
  } else if (it.kind === 'shape' && it.shape) {
    drawVisual(f, ctx, a, { picture: null, natural: null, opaque: false }, a.fade, true);
  } else if (it.kind === 'adjust') {
    // An adjustment layer is a picture of everything below it, drawn back over it.
    const below = snapshot(f, ctx, { x: 0, y: 0, w: f.w, h: f.h });
    drawVisual(f, ctx, a, { picture: recoloured(f, it, below, false), natural: { width: f.W, height: f.H }, opaque: !it.chroma }, a.fade, true);
    f.env.release(below);
  }
}

function snapshot(f: Frame, ctx: Ctx2D, r: Rect): Surface {
  const s = f.env.surface(r.w, r.h);
  s.ctx.drawImage(ctx.canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return s;
}

/** Hidden area: whatever lies below is blurred or turned into squares. */
function drawHidden(f: Frame, ctx: Ctx2D, a: ActiveItem<Overlay>) {
  const it = a.item, b = it.blur;
  if (!b) return;
  const placed = placeItem(it, a.local, null, f.W, f.H), { m, motion, opacity } = transform(f, a, placed, true, false);
  if (opacity <= 0 || placed.w <= 0 || placed.h <= 0) return;
  const { w, h } = placed, box: Rect = { x: -w / 2, y: -h / 2, w, h };
  const area = pixelRect(boundsOf(m, box), { x: 0, y: 0, w: f.w, h: f.h });
  if (!area) return;
  const level = clamp(it.keyframes?.blur?.length ? valueOf(it, 'blur', a.local) : b.amount);
  ctx.save();
  ctx.setTransform(...m);
  if (motion) clipMotion(ctx, motion, w, h);
  ctx.beginPath();
  outline(ctx, b.shape === 'ellipse' ? 'ellipse' : 'rect', w, h, it.radius ?? 0);
  ctx.clip();
  ctx.globalAlpha = opacity;
  if (b.style === 'pixelate') {
    const below = snapshot(f, ctx, area);
    ctx.setTransform(1, 0, 0, 1, area.x, area.y);
    drawPixelated(f.env, ctx, below, lerp(0.012, 0.1, level) * f.h, area.w, area.h);
    f.env.release(below);
  } else {
    const sigma = lerp(0.008, 0.1, level) * f.h, wide = pixelRect(grow(area, 3 * sigma), { x: 0, y: 0, w: f.w, h: f.h })!;
    const below = snapshot(f, ctx, wide);
    ctx.setTransform(1, 0, 0, 1, wide.x, wide.y);
    drawBlurred(f.env, ctx, below, wide.w, wide.h, sigma);
    f.env.release(below);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- any item with a box

const valueOf = (item: VisualProps, key: 'blur' | 'opacity', local: number) => propAt(item, key, local, key === 'opacity' ? 1 : 0);

interface Transform { m: Matrix; motion: PictureMotion | null; opacity: number }

/** Matrix from the item's box (project pixels around its centre) to the target, with animations. `solid`: no see-through parts. */
function transform(f: Frame, a: ActiveItem<Clip | Overlay>, p: Placement, upper: boolean, solid: boolean): Transform {
  const it = a.item;
  // A transition takes the place of an entrance or exit on the same edge.
  const cut = upper ? { from: false, to: false } : { to: f.cp.transitions.some((t) => t.to === it), from: f.cp.transitions.some((t) => t.from === it) };
  const item = { animIn: cut.to ? undefined : it.animIn, animOut: cut.from ? undefined : it.animOut, animLoop: it.animLoop };
  const room = { x: p.x / f.W, y: p.y / f.H, w: p.w / f.W, h: p.h / f.H };
  const motion = pictureMotion(item, { local: a.local, len: a.len, step: 1 / f.cp.fps }, room, solid ? { rotation: p.rotation, aspect: f.W / f.H } : null);
  const v = motion ?? still();
  const m = multiply(f.base, place(p.x + v.dx * f.W, p.y + v.dy * f.H, p.rotation + v.rotation, v.scale * v.stretchX, v.scale * v.stretchY));
  return { m, motion, opacity: clamp(valueOf(it, 'opacity', a.local)) * v.opacity };
}

function drawVisual(f: Frame, ctx: Ctx2D, a: ActiveItem<Clip | Overlay>, source: Source, fade: number, upper: boolean) {
  const it = a.item, placed = placeItem(it, a.local, source.natural, f.W, f.H), t = transform(f, a, placed, upper, source.opaque && !it.mask && !it.radius);
  const { motion } = t, opacity = t.opacity * fade, { w, h } = placed;
  if (opacity <= 0.001 || w <= 0 || h <= 0) return;
  let { m } = t;
  if (isUpright(m) && !motion && standsStill(it)) m = onWholePixels(f, m, w, h);

  const effects = activeEffects(it.effects), sigma = blurSigma(valueOf(it, 'blur', a.local), f.h) + (motion?.blur ?? 0) * f.h;
  const shape = 'shape' in it && it.kind === 'shape' ? it.shape! : null;
  const paintShape = shape ? (c: Ctx2D) => drawShape(c, shape, w, h, { unit: f.H, part: clamp((a.local + 0.5 / f.cp.fps) / a.len), draw: motion?.draw ?? 1 }) : null;
  const shapeLut = shape ? colorTable(it, f.cp.project, f.env.draft) : null;

  let picture = source.picture, crop = placed.crop, box: Rect = { x: -w / 2, y: -h / 2, w, h };
  let owned: Surface | null = null;
  if (effects.length || sigma > 0.3 || shapeLut) {
    const natural = shape ? shapeBounds(shape, w, h, f.H) : box;
    const made = flattened(f, a, natural, m, { picture, crop, paintShape, opaque: source.opaque, sigma, flip: [it.flipX, it.flipY] });
    owned = made.surface;
    if (shapeLut) { const p = f.env.pixels(owned, { lut: shapeLut }), s = copyOf(f.env, p); f.env.release(owned); owned = s; }
    picture = owned; box = made.box; crop = { x: 0, y: 0, w: 1, h: 1 };
  }

  const mask = it.mask, soft = !!mask && (mask.feather > 0 || mask.type === 'linear');
  const radius = it.radius && !mask ? clamp(it.radius, 0, 0.5) * Math.min(w, h) : 0;
  const rim = it.border && it.border.width > 0 && mask?.type !== 'linear' ? { width: it.border.width * f.H, color: it.border.color } : null;
  const flip: [number, number] = owned ? [1, 1] : [it.flipX ? -1 : 1, it.flipY ? -1 : 1];

  const paintRim = (c: Ctx2D, to: Matrix) => {
    if (!rim) return;
    c.save();
    c.setTransform(...to);
    drawRim(c, rim, mask, w, h, radius, 0.5 / Math.hypot(to[0], to[1]));
    c.restore();
  };
  /** Picture, cut-out and border; `to` maps box to target pixels. */
  const content = (c: Ctx2D, to: Matrix) => {
    c.save();
    c.setTransform(...to);
    if (radius > 0 || (mask && !soft)) {
      c.beginPath();
      if (mask) maskPath(c, mask, w, h); else c.roundRect(-w / 2, -h / 2, w, h, radius);
      c.clip(mask?.invert ? 'evenodd' : 'nonzero');
    }
    if (picture) drawPicture(f.env, c, to, picture, crop, box, flip); else paintShape!(c);
    c.restore();
    // A soft edge is cut out afterwards, and the border goes over it.
    if (!soft) paintRim(c, to);
  };

  ctx.save();
  ctx.setTransform(...m);
  if (motion) clipMotion(ctx, motion, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const blend = upper && it.blend && it.blend !== 'normal' ? (it.blend === 'add' ? 'lighter' : it.blend) : null;
  const reach = rim ? rim.width : 0, natural = shape && !owned ? shapeBounds(shape, w, h, f.H) : box;
  const area = pixelRect(grow(boundsOf(m, grow(natural, reach)), 1), { x: 0, y: 0, w: f.w, h: f.h });
  const together = soft || (!!mask && !!rim && (opacity < 1 || !!blend));

  const drawContent = (paint: (c: Ctx2D, base: Matrix) => void) => {
    if (it.shadow && it.shadow.opacity > 0) {
      const s = it.shadow, dx = s.x * f.h, dy = s.y * f.h, blurred = (s.blur * f.h) / 2;
      const all = pixelRect(grow(boundsOf(m, grow(natural, reach)), 1), { x: -3 * blurred - Math.abs(dx), y: -3 * blurred - Math.abs(dy), w: f.w + 6 * blurred + 2 * Math.abs(dx), h: f.h + 6 * blurred + 2 * Math.abs(dy) });
      if (all) drawSoftShape(f.env, ctx, { ...all, x: all.x + dx, y: all.y + dy }, blurred, rgba(s.color, s.opacity * opacity), (c, base) => paint(c, multiply(base, [1, 0, 0, 1, dx, dy])));
    }
    ctx.globalAlpha = opacity;
    if (blend) ctx.globalCompositeOperation = blend;
    if (area) paint(ctx, IDENTITY);
  };

  if (together && area) {
    const group = f.env.surface(area.w, area.h), to = multiply([1, 0, 0, 1, -area.x, -area.y], m);
    content(group.ctx, to);
    if (soft) { softMask(f, group, mask!, to, w, h, !!rim); paintRim(group.ctx, to); }
    drawContent((c, base) => {
      reduced(f.env, group, base[0], (p) => { c.setTransform(...base); c.drawImage(p.image, area.x, area.y, area.w, area.h); });
    });
    f.env.release(group);
  } else drawContent((c, base) => content(c, multiply(base, m)));
  ctx.restore();
  if (owned) f.env.release(owned);
}

/** Moves an upright box onto whole target pixels, so that nothing is blurred by half a pixel. */
function onWholePixels(f: Frame, m: Matrix, w: number, h: number): Matrix {
  const dw = snapLength(w * m[0], f.w), dh = snapLength(h * m[3], f.h);
  return [dw / w, 0, 0, dh / h, Math.round(m[4] - dw / 2) + dw / 2, Math.round(m[5] - dh / 2) + dh / 2];
}

function drawPicture(env: RenderEnv, c: Ctx2D, to: Matrix, picture: Picture, crop: Placement['crop'], box: Rect, [fx, fy]: [number, number]) {
  let { x, y, w, h } = box;
  const scale = Math.max((Math.hypot(to[0], to[1]) * w) / (crop.w * picture.width), (Math.hypot(to[2], to[3]) * h) / (crop.h * picture.height));
  if (isUpright(to)) {
    // Work out the target rectangle here: exact whole numbers let Skia copy pixels instead of filtering them.
    const tidy = (v: number) => (Math.abs(v - Math.round(v)) < 1e-3 ? Math.round(v) : v);
    x = tidy(x * to[0] + to[4]); y = tidy(y * to[3] + to[5]); w = tidy(w * to[0]); h = tidy(h * to[3]);
    c.setTransform(fx, 0, 0, fy, fx < 0 ? 2 * x + w : 0, fy < 0 ? 2 * y + h : 0);
  } else if (fx < 0 || fy < 0) c.scale(fx, fy);
  reduced(env, picture, scale, (p) => {
    setSmoothing(c, scale);
    const part: [number, number, number, number] | null = crop.w === 1 && crop.h === 1 ? null : [crop.x * p.width, crop.y * p.height, crop.w * p.width, crop.h * p.height];
    if (isUpright(to)) drawUpright(c, p.image, part, [x, y, w, h]);
    else if (part) c.drawImage(p.image, ...part, x, y, w, h);
    else c.drawImage(p.image, x, y, w, h);
  });
}

interface Flat { picture: Picture | null; crop: Placement['crop']; paintShape: ((c: Ctx2D) => void) | null; opaque: boolean; sigma: number; flip: [boolean?, boolean?] }

/** The item's own picture after effects and blur, upright and in target resolution. `box` says where it belongs. */
function flattened(f: Frame, a: ActiveItem<Clip | Overlay>, box: Rect, m: Matrix, s: Flat): { surface: Surface; box: Rect } {
  const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]), limit = 1.5 * Math.max(f.w, f.h);
  const k = Math.min(1, limit / Math.max(box.w * sx, box.h * sy));
  const w = Math.max(1, Math.round(box.w * sx * k)), h = Math.max(1, Math.round(box.h * sy * k));
  const effects = activeEffects(a.item.effects);
  const margin = Math.ceil(effectMargin(effects, f.h / 1080) + (s.opaque ? 0 : 3 * s.sigma * k));
  let layer = f.env.surface(w + 2 * margin, h + 2 * margin);
  const to: Matrix = [w / box.w, 0, 0, h / box.h, margin - (box.x * w) / box.w, margin - (box.y * h) / box.h];
  layer.ctx.save();
  if (s.picture) drawPicture(f.env, layer.ctx, to, s.picture, s.crop, box, [s.flip[0] ? -1 : 1, s.flip[1] ? -1 : 1]);
  else { layer.ctx.setTransform(...to); s.paintShape!(layer.ctx); }
  layer.ctx.restore();
  layer = applyEffects(f, layer, effects, { local: a.local, opaque: s.opaque && !margin });
  if (s.sigma > 0.3) {
    const soft = f.env.surface(layer.width, layer.height);
    drawBlurred(f.env, soft.ctx, layer, layer.width, layer.height, s.sigma * k, s.opaque);
    f.env.release(layer);
    layer = soft;
  }
  const mx = (margin * box.w) / w, my = (margin * box.h) / h;
  return { surface: layer, box: { x: box.x - mx, y: box.y - my, w: box.w + 2 * mx, h: box.h + 2 * my } };
}

/** Limits drawing to what an entrance or exit shows so far. */
function clipMotion(ctx: Ctx2D, motion: PictureMotion, w: number, h: number) {
  const r = motion.reveal;
  if (r) {
    // Sides that are fully open stay open for borders and shadows.
    const far = 4 * Math.max(w, h), x0 = r.x0 > 0 ? (r.x0 - 0.5) * w : -far, y0 = r.y0 > 0 ? (r.y0 - 0.5) * h : -far;
    const x1 = r.x1 < 1 ? (r.x1 - 0.5) * w : far, y1 = r.y1 < 1 ? (r.y1 - 0.5) * h : far;
    ctx.beginPath();
    ctx.rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    ctx.clip();
  }
  if (motion.iris != null && motion.iris < 1) {
    ctx.beginPath();
    ctx.arc(0, 0, (motion.iris * Math.hypot(w, h)) / 2, 0, 2 * Math.PI);
    ctx.clip();
  }
}

// ---------------------------------------------------------------- masks and borders

/** Outline of a hard mask in the item's box. Inverted masks need the even-odd rule. */
function maskPath(c: Ctx2D, k: Mask, w: number, h: number, inset = 0) {
  if (k.invert) c.rect(-4 * w, -4 * h, 8 * w, 8 * h);
  const m = c.getTransform();
  c.translate((k.x - 0.5) * w, (k.y - 0.5) * h);
  c.rotate((k.rotation * Math.PI) / 180);
  outline(c, k.type, Math.max(0.01, k.w * w - 2 * inset), Math.max(0.01, k.h * h - 2 * inset), k.radius ?? 0);
  c.setTransform(m);
}

/** Cuts `group` with a mask that fades at its edge. `framed`: a border runs along the outline, and nothing shows beyond it. */
function softMask(f: Frame, group: Surface, k: Mask, to: Matrix, w: number, h: number, framed: boolean) {
  const s = f.env.surface(group.width, group.height), c = s.ctx, scale = Math.hypot(to[0], to[1]);
  c.fillStyle = '#fff';
  if (k.type === 'linear') {
    // One side of a line through x, y; the feather is the width of the change.
    c.setTransform(...multiply(to, place((k.x - 0.5) * w, (k.y - 0.5) * h, k.rotation)));
    const half = Math.max(0.75 / scale, (k.feather * Math.max(w, h)) / 2), far = 4 * (w + h);
    const g = c.createLinearGradient(0, -half, 0, half), [from, to2] = k.invert ? [1, 0] : [0, 1];
    for (let i = 0; i <= 6; i++) { const t = i / 6; g.addColorStop(t, `rgba(255,255,255,${lerp(from, to2, t * t * (3 - 2 * t))})`); }
    c.fillStyle = g;
    c.fillRect(-far, -far, 2 * far, 2 * far);
  } else {
    // Faded inwards: at the outline almost nothing is left, so a mask as large as the item has no hard edge. With a
    // border half is left there, so that the picture still reaches it.
    const soft = k.feather * 0.2 * Math.min(k.w * w, k.h * h), hard = f.env.surface(group.width, group.height), rule = k.invert ? 'evenodd' : 'nonzero';
    hard.ctx.fillStyle = '#fff';
    hard.ctx.setTransform(...to);
    hard.ctx.beginPath();
    maskPath(hard.ctx, k, w, h, framed ? 0 : 1.6 * soft);
    hard.ctx.fill(rule);
    if (framed) {
      c.setTransform(...to);
      c.beginPath();
      maskPath(c, k, w, h);
      c.clip(rule);
      c.setTransform(1, 0, 0, 1, 0, 0);
    }
    drawBlurred(f.env, c, hard, group.width, group.height, soft * scale, true);
    f.env.release(hard);
  }
  reset(group.ctx);
  group.ctx.globalCompositeOperation = 'destination-in';
  group.ctx.drawImage(s.image, 0, 0);
  group.ctx.globalCompositeOperation = 'source-over';
  f.env.release(s);
}

function drawRim(c: Ctx2D, rim: { width: number; color: string }, mask: Mask | undefined, w: number, h: number, radius: number, hair: number) {
  c.beginPath();
  if (mask) {
    maskPath(c, { ...mask, invert: false }, w, h);
    c.strokeStyle = rim.color;
    c.lineWidth = rim.width;
    c.lineJoin = 'round';
    c.stroke();
    return;
  }
  // A ring around the box that reaches a hair into it, so that no gap shows between picture and border.
  const b = rim.width, r = Math.max(0, radius);
  c.roundRect(-w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b, r > 0 ? r + b : 0);
  c.roundRect(-w / 2 + hair, -h / 2 + hair, w - 2 * hair, h - 2 * hair, Math.max(0, r - hair));
  c.fillStyle = rim.color;
  c.fill('evenodd');
}
