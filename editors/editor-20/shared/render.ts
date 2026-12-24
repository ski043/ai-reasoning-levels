/**
 * The compositor. It draws one moment of a project with the Canvas 2D API and is
 * used unchanged by the preview in the browser and by the export on the server.
 */
import type { Border, ChromaKey, ColorSettings, Mask, ProjectData, Shape, VisualProps } from './types.ts';
import { hasPixelWork } from './color.ts';
import { animState, motionState } from './anim.ts';
import { clamp, keyValue } from './timeline.ts';
import type { Layer, MediaLayer } from './scene.ts';
import { defaultCaptionStyle, drawCaption, drawTitle, type Ctx } from './text.ts';
import { drawTransition } from './transitions.ts';

export interface Drawable { image: any; width: number; height: number }
export interface Surface { canvas: any; ctx: Ctx }

export interface RenderEnv {
  /** A reusable offscreen canvas, cleared to transparent. */
  surface(name: string, w: number, h: number): Surface;
  /** The decoded picture for a layer, if it is available. */
  frame(layer: MediaLayer): Drawable | null;
  /** Colour correction and green screen. */
  process(key: string, d: Drawable, color: ColorSettings | undefined, chroma: ChromaKey | null | undefined): Drawable;
}

export interface Geometry {
  cx: number; cy: number; w: number; h: number;
  rotation: number; flipH: boolean; flipV: boolean;
  crop: { left: number; top: number; right: number; bottom: number };
  opacity: number; wipe: number; blur: number;
}

const NO_CROP = { left: 0, top: 0, right: 0, bottom: 0 };

/** Where a video or picture sits in a frame of W x H. */
export function layerGeometry(layer: MediaLayer, W: number, H: number): Geometry {
  const item = layer.item as VisualProps & MediaLayer['item'];
  const tr = item.transform ?? {};
  const kf = item.keyframes ?? {};
  const t = layer.local;
  const crop = tr.crop ?? NO_CROP;
  const mw = layer.media.width || W;
  const mh = layer.media.height || H;
  const cw = Math.max(1, mw * (1 - crop.left - crop.right));
  const ch = Math.max(1, mh * (1 - crop.top - crop.bottom));
  const base = item.fit === 'cover' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
  const anim = animState(item.animIn, item.animOut, t, layer.length);
  const motion = motionState(item.motion, t, layer.length);
  const scale = Math.max(0, keyValue(kf.scale, t, tr.scale ?? 1)) * anim.scale * motion.scale;
  return {
    cx: W / 2 + (keyValue(kf.x, t, tr.x ?? 0) + anim.dx + motion.dx) * W,
    cy: H / 2 + (keyValue(kf.y, t, tr.y ?? 0) + anim.dy + motion.dy) * H,
    w: cw * base * scale,
    h: ch * base * scale,
    rotation: keyValue(kf.rotation, t, tr.rotation ?? 0) + anim.rotation + motion.rotation,
    flipH: !!tr.flipH,
    flipV: !!tr.flipV,
    crop,
    opacity: clamp(keyValue(kf.opacity, t, tr.opacity ?? 1), 0, 1) * anim.alpha,
    wipe: anim.wipe,
    blur: anim.blur + (item.color?.blur ?? 0) * 0.05,
  };
}

/** Run a drawing on a shrunken copy so that blurring stays cheap and looks alike everywhere. */
function blurInto(env: RenderEnv, name: string, w: number, h: number, radius: number, draw: (c: Ctx, sw: number, sh: number, margin: number) => void) {
  const factor = clamp(radius / 2.5, 1, 24);
  const sw = Math.max(2, Math.round(w / factor));
  const sh = Math.max(2, Math.round(h / factor));
  const r = radius / factor;
  const src = env.surface(`${name}:src`, sw, sh);
  draw(src.ctx, sw, sh, 0);
  const out = env.surface(`${name}:out`, sw, sh);
  const m = Math.ceil(r * 1.5);
  out.ctx.filter = `blur(${r.toFixed(2)}px)`;
  // Overscan so that the borders do not fade towards transparent.
  out.ctx.drawImage(src.canvas, -m, -m, sw + 2 * m, sh + 2 * m);
  out.ctx.filter = 'none';
  return out;
}

function maskPath(ctx: Ctx, mask: Mask | null | undefined, w: number, h: number) {
  ctx.beginPath();
  if (mask?.shape === 'circle') {
    const r = Math.min(w, h) / 2;
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  } else if (mask?.shape === 'rounded') {
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * clamp(mask.radius ?? 0.12, 0, 0.5));
  } else ctx.rect(-w / 2, -h / 2, w, h);
}

function drawPlaced(ctx: Ctx, env: RenderEnv, d: Drawable, layer: MediaLayer, g: Geometry, H: number) {
  const item = layer.item as VisualProps;
  const sx = g.crop.left * d.width;
  const sy = g.crop.top * d.height;
  const sw = Math.max(1, d.width * (1 - g.crop.left - g.crop.right));
  const sh = Math.max(1, d.height * (1 - g.crop.top - g.crop.bottom));
  const mask = item.mask;
  const border: Border | null | undefined = item.border;
  ctx.translate(g.cx, g.cy);
  if (g.rotation) ctx.rotate((g.rotation * Math.PI) / 180);
  const circle = mask?.shape === 'circle';
  const bw = circle ? Math.min(g.w, g.h) : g.w;
  const bh = circle ? Math.min(g.w, g.h) : g.h;
  if (item.shadow && item.shadow > 0) {
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${clamp(item.shadow, 0, 1) * 0.8})`;
    ctx.shadowBlur = H * 0.05;
    ctx.shadowOffsetY = H * 0.012;
    ctx.fillStyle = '#000';
    maskPath(ctx, mask, g.w, g.h);
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  if (g.wipe < 1) {
    ctx.beginPath();
    ctx.rect(-g.w / 2, -g.h / 2, g.w * g.wipe, g.h);
    ctx.clip();
  }
  if (mask && mask.shape !== 'rect') { maskPath(ctx, mask, g.w, g.h); ctx.clip(); }
  if (g.flipH || g.flipV) ctx.scale(g.flipH ? -1 : 1, g.flipV ? -1 : 1);
  if (g.blur > 0.0005 && g.w >= 2 && g.h >= 2) {
    const out = blurInto(env, `blur:${layer.key}`, g.w, g.h, g.blur * H, (c, w, h) => c.drawImage(d.image, sx, sy, sw, sh, 0, 0, w, h));
    ctx.drawImage(out.canvas, -g.w / 2, -g.h / 2, g.w, g.h);
  } else {
    ctx.drawImage(d.image, sx, sy, sw, sh, -g.w / 2, -g.h / 2, g.w, g.h);
  }
  ctx.restore();
  if (border && border.width > 0 && g.wipe >= 1) {
    ctx.strokeStyle = border.color;
    ctx.lineWidth = border.width * H;
    maskPath(ctx, mask, bw, bh);
    ctx.stroke();
  }
}

export function drawMediaLayer(ctx: Ctx, env: RenderEnv, layer: MediaLayer, W: number, H: number): void {
  const item = layer.item as VisualProps;
  const g = layerGeometry(layer, W, H);
  const alpha = layer.alpha * g.opacity;
  if (alpha <= 0.001 || g.w < 0.5 || g.h < 0.5) return;
  let d = env.frame(layer);
  if (!d) return;
  if (hasPixelWork(item.color, item.chroma)) d = env.process(layer.key, d, item.color, item.chroma);
  const blend = (item.blend || 'source-over') as GlobalCompositeOperation;
  const compound = item.fit === 'blur' || !!item.border?.width || !!item.shadow;
  const paint = (c: Ctx) => {
    if (item.fit === 'blur') {
      const scale = Math.max(W / d!.width, H / d!.height) * 1.08;
      const out = blurInto(env, `bg:${layer.key}`, W, H, H * 0.03, (s, w, h) => {
        const k = w / W;
        s.drawImage(d!.image, (w - d!.width * scale * k) / 2, (h - d!.height * scale * k) / 2, d!.width * scale * k, d!.height * scale * k);
      });
      c.drawImage(out.canvas, 0, 0, W, H);
      c.fillStyle = 'rgba(0,0,0,0.28)';
      c.fillRect(0, 0, W, H);
    }
    c.save();
    drawPlaced(c, env, d!, layer, g, H);
    c.restore();
  };
  ctx.save();
  if (compound && alpha < 0.999) {
    const s = env.surface(`group:${layer.key}`, W, H);
    paint(s.ctx);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = blend;
    ctx.drawImage(s.canvas, 0, 0);
  } else {
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = blend;
    paint(ctx);
  }
  ctx.restore();
}

export function drawShape(ctx: Ctx, shape: Shape, W: number, H: number, local: number, length: number): void {
  const s = animState(shape.animIn, shape.animOut, local, length);
  const alpha = (shape.opacity ?? 1) * s.alpha;
  if (alpha <= 0.001) return;
  const w = shape.w * W;
  const h = shape.h * H;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate((shape.x + s.dx) * W, (shape.y + s.dy) * H);
  const rot = (shape.rotation ?? 0) + s.rotation;
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (s.scale !== 1) ctx.scale(s.scale, s.scale);
  if (s.wipe < 1) {
    ctx.beginPath();
    ctx.rect(-w / 2 - H * 0.05, -h / 2 - H * 0.05, (w + H * 0.1) * s.wipe, h + H * 0.1);
    ctx.clip();
  }
  const line = Math.max(1, shape.strokeWidth * H);
  ctx.lineWidth = line;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.beginPath();
  if (shape.type === 'ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (shape.type === 'rect') ctx.roundRect(-w / 2, -h / 2, w, h, Math.min((shape.radius ?? 0) * H, w / 2, h / 2));
  else if (shape.type === 'line') { ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); }
  if (shape.type === 'arrow') {
    const head = Math.min(w * 0.5, line * 3.2);
    ctx.moveTo(-w / 2, 0);
    ctx.lineTo(w / 2 - head * 0.8, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2 - head, -head * 0.62);
    ctx.lineTo(w / 2 - head, head * 0.62);
    ctx.closePath();
    ctx.fill();
  } else if (shape.fill && shape.type !== 'line') ctx.fill();
  else ctx.stroke();
  ctx.restore();
}

export function renderScene(ctx: Ctx, project: ProjectData, W: number, H: number, layers: Layer[], env: RenderEnv): void {
  const background = project.background || '#000000';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);
  for (const layer of layers) {
    switch (layer.kind) {
      case 'media':
        drawMediaLayer(ctx, env, layer, W, H);
        break;
      case 'transition': {
        const sides = [layer.a, layer.b].map((side, i) => {
          const s = env.surface(i ? 'trB' : 'trA', W, H);
          s.ctx.fillStyle = background;
          s.ctx.fillRect(0, 0, W, H);
          s.ctx.imageSmoothingQuality = 'low';
          if (side) drawMediaLayer(s.ctx, env, side, W, H);
          return s;
        });
        drawTransition(ctx, layer.type, layer.p, sides[0]!, sides[1]!, W, H, env);
        break;
      }
      case 'shape':
        drawShape(ctx, layer.shape, W, H, layer.local, layer.length);
        break;
      case 'title':
        drawTitle(ctx, layer.title, W, H, layer.local, layer.length, (draw, radius) => {
          const out = blurInto(env, 'titleBlur', W, H, radius, (c, w) => {
            const full = env.surface('titleFull', W, H);
            draw(full.ctx);
            c.drawImage(full.canvas, 0, 0, w, Math.round((w * H) / W));
          });
          ctx.drawImage(out.canvas, 0, 0, W, H);
        });
        break;
      case 'caption':
        drawCaption(ctx, layer.caption, project.captionStyle ?? defaultCaptionStyle(), W, H, layer.t);
        break;
    }
  }
  ctx.restore();
}
