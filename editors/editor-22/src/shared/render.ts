// The compositor: draws one frame of a project onto a 2D canvas. The browser
// preview and the server export both call renderFrame().
import type { Clip, ProjectData, TransitionType } from './model.ts';
import { composeFrame, type MainLayer, type TransitionWindow, type VisualLayer } from './layers.ts';
import { animState, drawTitle, type Ctx, type ItemBox, type Surface } from './text.ts';
import { clamp, clipDuration, ease, keyframeValue } from './time.ts';

export interface DrawSource {
  image: CanvasImageSource;
  width: number;
  height: number;
}

export interface RenderEnv {
  /** Size of the target canvas (the preview may be smaller than the project). */
  W: number;
  H: number;
  /** Picture for a layer with colour grade and keying applied, or null if not ready. */
  source(layer: VisualLayer): DrawSource | null;
  /** A reusable offscreen canvas of the given size. */
  surface(name: string, width: number, height: number): Surface;
}

export interface Placement {
  cx: number;
  cy: number;
  dw: number;
  dh: number;
  /** Radians. */
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Where a clip's picture lands in the frame at `local` seconds into the clip. */
export function placeClip(clip: Clip, srcW: number, srcH: number, W: number, H: number, local: number): Placement {
  const inside = clamp(local, 0, clipDuration(clip));
  const crop = clip.crop;
  const left = clamp(crop?.left ?? 0, 0, 0.95);
  const top = clamp(crop?.top ?? 0, 0, 0.95);
  const sw = Math.max(1, srcW * Math.max(0.05, 1 - left - clamp(crop?.right ?? 0, 0, 0.95)));
  const sh = Math.max(1, srcH * Math.max(0.05, 1 - top - clamp(crop?.bottom ?? 0, 0, 0.95)));
  const fit = clip.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  const tr = clip.transform;
  const kf = clip.keyframes;
  const scale = Math.max(0.001, keyframeValue(kf?.scale, inside, tr?.scale ?? 1));
  const x = keyframeValue(kf?.x, inside, tr?.x ?? 0);
  const y = keyframeValue(kf?.y, inside, tr?.y ?? 0);
  const rot = keyframeValue(kf?.rotation, inside, tr?.rotation ?? 0);
  return {
    cx: W / 2 + x * W,
    cy: H / 2 + y * H,
    dw: sw * fit * scale,
    dh: sh * fit * scale,
    rotation: (rot * Math.PI) / 180,
    flipH: !!tr?.flipH,
    flipV: !!tr?.flipV,
    sx: srcW * left,
    sy: srcH * top,
    sw,
    sh,
  };
}

export function placementBox(p: Placement): ItemBox {
  return { cx: p.cx, cy: p.cy, w: p.dw, h: p.dh, rotation: p.rotation };
}

const BLEND: Record<string, GlobalCompositeOperation> = {
  normal: 'source-over',
  screen: 'screen',
  multiply: 'multiply',
  overlay: 'overlay',
  add: 'lighter',
  lighten: 'lighten',
  darken: 'darken',
  'soft-light': 'soft-light',
  difference: 'difference',
};

/** Draws `image` blurred by `sigma` target pixels, without dark edges. */
function blurredCopy(env: RenderEnv, name: string, image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, w: number, h: number, sigma: number): CanvasImageSource {
  // Work on a smaller copy when the blur is strong; it looks the same and is much faster.
  const k = clamp(Math.floor(sigma / 3), 1, 12);
  const bw = Math.max(2, Math.round(w / k));
  const bh = Math.max(2, Math.round(h / k));
  const s = env.surface(name, bw, bh);
  const radius = sigma / k;
  const m = Math.ceil(radius * 2);
  s.ctx.clearRect(0, 0, bw, bh);
  s.ctx.filter = `blur(${radius.toFixed(2)}px)`;
  s.ctx.drawImage(image, sx, sy, sw, sh, -m, -m, bw + 2 * m, bh + 2 * m);
  s.ctx.filter = 'none';
  return s.canvas;
}

function coversFrame(p: Placement, W: number, H: number): boolean {
  return p.rotation === 0 && p.cx - p.dw / 2 <= 0.5 && p.cy - p.dh / 2 <= 0.5 && p.cx + p.dw / 2 >= W - 0.5 && p.cy + p.dh / 2 >= H - 0.5;
}

export function drawLayer(ctx: Ctx, layer: VisualLayer, env: RenderEnv): void {
  const { clip } = layer;
  const { W, H } = env;
  const src = env.source(layer);
  if (!src || src.width <= 0 || src.height <= 0) return;
  const duration = clipDuration(clip);
  const anim = animState(clip, clamp(layer.local, 0, duration), duration, W, H);
  const alpha = layer.opacity * anim.alpha;
  if (alpha <= 0.001 || anim.wipe <= 0.001) return;
  const p = placeClip(clip, src.width, src.height, W, H, layer.local);
  p.cx += anim.dx;
  p.cy += anim.dy;
  p.dw *= anim.scale;
  p.dh *= anim.scale;

  if (layer.role === 'main' && clip.backdrop === 'blur' && !coversFrame(p, W, H)) {
    const cover = Math.max(W / p.sw, H / p.sh);
    const bw = p.sw * cover;
    const bh = p.sh * cover;
    const blurred = blurredCopy(env, 'backdrop', src.image, p.sx, p.sy, p.sw, p.sh, bw / 4, bh / 4, (H * 0.04) / 4);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(blurred, (W - bw) / 2, (H - bh) / 2, bw, bh);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  let image = src.image;
  let { sx, sy, sw, sh } = p;
  const blur = clip.color?.blur ?? 0;
  const sigma = blur * 0.04 * H + anim.blur;
  if (sigma > 0.4) {
    const bw = Math.min(p.dw, W * 2);
    const bh = Math.min(p.dh, H * 2);
    image = blurredCopy(env, 'blur', src.image, sx, sy, sw, sh, bw, bh, sigma * (bw / p.dw));
    sx = 0;
    sy = 0;
    sw = (image as { width: number }).width;
    sh = (image as { height: number }).height;
  }

  const radius = (clip.radius ?? 0) * Math.min(p.dw, p.dh);
  const straight = p.rotation === 0;
  let x = -p.dw / 2;
  let y = -p.dh / 2;
  let w = p.dw;
  let h = p.dh;
  let tx = p.cx;
  let ty = p.cy;
  if (straight) {
    // Snap to whole pixels so an unscaled picture stays sharp.
    const x0 = Math.round(p.cx - p.dw / 2);
    const y0 = Math.round(p.cy - p.dh / 2);
    w = Math.round(p.cx + p.dw / 2) - x0;
    h = Math.round(p.cy + p.dh / 2) - y0;
    tx = x0 + w / 2;
    ty = y0 + h / 2;
    x = -w / 2;
    y = -h / 2;
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(tx, ty);
  if (p.rotation) ctx.rotate(p.rotation);

  if ((clip.shadow ?? 0) > 0) {
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${(0.75 * clip.shadow!).toFixed(3)})`;
    ctx.shadowBlur = H * 0.04;
    ctx.shadowOffsetY = H * 0.012;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
    ctx.restore();
  }

  ctx.globalCompositeOperation = BLEND[clip.blend ?? 'normal'] ?? 'source-over';
  ctx.save();
  if (radius > 0.5) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();
  }
  if (anim.wipe < 1) {
    ctx.beginPath();
    ctx.rect(x, y, w * anim.wipe, h);
    ctx.clip();
  }
  if (p.flipH || p.flipV) ctx.scale(p.flipH ? -1 : 1, p.flipV ? -1 : 1);
  ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();

  const vignette = clip.color?.vignette ?? 0;
  if (vignette > 0) {
    const r = Math.hypot(w, h) / 2;
    const g = ctx.createRadialGradient(0, 0, r * 0.35, 0, 0, r);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.55, `rgba(0,0,0,${(vignette * 0.25).toFixed(3)})`);
    g.addColorStop(1, `rgba(0,0,0,${(vignette * 0.85).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  }

  if (clip.border && clip.border.width > 0) {
    ctx.strokeStyle = clip.border.color;
    ctx.lineWidth = clip.border.width * H;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.stroke();
  }
  ctx.restore();
}

function fillFrame(ctx: Ctx, color: string, W: number, H: number): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
}

function drawTransition(
  ctx: Ctx,
  type: TransitionType,
  progress: number,
  A: CanvasImageSource,
  B: CanvasImageSource,
  env: RenderEnv,
): void {
  const { W, H } = env;
  const p = clamp(progress, 0, 1);
  const e = ease(p, 'inout');
  const full = (img: CanvasImageSource, dx = 0, dy = 0) => ctx.drawImage(img, dx, dy, W, H);
  const zoomed = (img: CanvasImageSource, s: number) => ctx.drawImage(img, (W - W * s) / 2, (H - H * s) / 2, W * s, H * s);
  const alphaDraw = (a: number, fn: () => void) => {
    ctx.save();
    ctx.globalAlpha = clamp(a, 0, 1);
    fn();
    ctx.restore();
  };
  const clipDraw = (x: number, y: number, w: number, h: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    full(B);
    ctx.restore();
  };
  switch (type) {
    case 'dip-black':
    case 'dip-white': {
      const color = type === 'dip-black' ? '#000000' : '#ffffff';
      full(p < 0.5 ? A : B);
      alphaDraw(p < 0.5 ? p * 2 : (1 - p) * 2, () => fillFrame(ctx, color, W, H));
      break;
    }
    case 'flash': {
      full(A);
      alphaDraw(clamp((p - 0.35) / 0.3, 0, 1), () => full(B));
      alphaDraw(Math.sin(Math.PI * p) ** 2, () => fillFrame(ctx, '#ffffff', W, H));
      break;
    }
    case 'blur': {
      const sigma = Math.sin(Math.PI * p) * H * 0.05;
      const a = sigma > 0.4 ? blurredCopy(env, 'blurA', A, 0, 0, W, H, W, H, sigma) : A;
      const b = sigma > 0.4 ? blurredCopy(env, 'blurB', B, 0, 0, W, H, W, H, sigma) : B;
      full(a);
      alphaDraw(e, () => full(b));
      break;
    }
    case 'zoom-in':
      zoomed(A, 1 + e * 0.7);
      alphaDraw(clamp(p * 1.6 - 0.3, 0, 1), () => zoomed(B, 1 + (1 - e) * 0.35));
      break;
    case 'zoom-out':
      zoomed(B, 1 + (1 - e) * 0.7);
      alphaDraw(clamp(1.3 - p * 1.6, 0, 1), () => zoomed(A, 1 - e * 0.25));
      break;
    case 'wipe-left':
      full(A);
      clipDraw(W * (1 - e), 0, W * e, H);
      break;
    case 'wipe-right':
      full(A);
      clipDraw(0, 0, W * e, H);
      break;
    case 'wipe-up':
      full(A);
      clipDraw(0, H * (1 - e), W, H * e);
      break;
    case 'wipe-down':
      full(A);
      clipDraw(0, 0, W, H * e);
      break;
    case 'slide-left':
      full(A);
      full(B, Math.round(W * (1 - e)), 0);
      break;
    case 'slide-right':
      full(A);
      full(B, Math.round(-W * (1 - e)), 0);
      break;
    case 'slide-up':
      full(A);
      full(B, 0, Math.round(H * (1 - e)));
      break;
    case 'push-left': {
      const dx = Math.round(W * e);
      full(A, -dx, 0);
      full(B, W - dx, 0);
      break;
    }
    case 'push-up': {
      const dy = Math.round(H * e);
      full(A, 0, -dy);
      full(B, 0, H - dy);
      break;
    }
    case 'circle':
      full(A);
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.max(0.5, (Math.hypot(W, H) / 2) * e), 0, Math.PI * 2);
      ctx.clip();
      full(B);
      ctx.restore();
      break;
    case 'spin': {
      fillFrame(ctx, '#000000', W, H);
      const half = p < 0.5;
      const k = half ? ease(p * 2, 'in') : 1 - ease((p - 0.5) * 2, 'out');
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate((half ? 1 : -1) * k * Math.PI * 0.6);
      const s = 1 - k * 0.6;
      ctx.scale(s, s);
      ctx.drawImage(half ? A : B, -W / 2, -H / 2, W, H);
      ctx.restore();
      break;
    }
    default:
      full(A);
      alphaDraw(p, () => full(B));
  }
}

function drawMain(ctx: Ctx, main: MainLayer, env: RenderEnv, background: string): void {
  const { W, H } = env;
  if (main.kind === 'single') {
    drawLayer(ctx, main.layer, env);
    return;
  }
  const paint = (name: string, layer: VisualLayer): CanvasImageSource => {
    const s = env.surface(name, W, H);
    s.ctx.globalAlpha = 1;
    s.ctx.globalCompositeOperation = 'source-over';
    fillFrame(s.ctx, background, W, H);
    drawLayer(s.ctx, layer, env);
    return s.canvas;
  };
  const a = paint('transitionA', main.from);
  const b = paint('transitionB', main.to);
  drawTransition(ctx, main.type, main.progress, a, b, env);
}

export function renderFrame(ctx: Ctx, project: ProjectData, frame: number, env: RenderEnv, windows?: TransitionWindow[]): void {
  const { W, H } = env;
  const layers = composeFrame(project, frame, windows);
  const background = project.background ?? '#000000';
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  fillFrame(ctx, background, W, H);
  if (layers.main) drawMain(ctx, layers.main, env, background);
  for (const layer of layers.overlays) drawLayer(ctx, layer, env);
  for (const t of layers.titles) {
    drawTitle(ctx, t.title, t.local, t.duration, W, H, () => env.surface('title', W, H));
  }
  ctx.restore();
}
