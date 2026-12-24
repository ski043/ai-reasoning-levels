// Draws one frame of a project. Runs unchanged in the browser (preview) and on
// the server (export); the Env supplies pictures and scratch canvases.
import type { Clip, MediaLookup, Overlay, ProjectData, Visual } from './types.ts';
import { activeAt, clamp, EPS, fadeAt, placementAt, transitionWindows, type Placement, type TransitionWindow } from './timeline.ts';
import { gradeParams, type GradeParams } from './grade.ts';
import { DEFAULT_CAPTION_STYLE, drawCaption, drawTitle } from './text.ts';

export interface Picture {
  image: any;
  width: number;
  height: number;
}

export interface Env {
  media: MediaLookup;
  /** The source picture for a layer key ("c:<clip>" or "o:<overlay>"), if loaded. */
  picture(key: string): Picture | null;
  grade(key: string, pic: Picture, params: GradeParams): Picture;
  canvas(key: string, w: number, h: number): { canvas: any; ctx: any };
}

/**
 * Blurs whatever `draw` paints and puts it on ctx. The work happens at reduced
 * size, which looks the same and is many times faster for large radii.
 */
function blurred(ctx: any, env: Env, radius: number, W: number, H: number, draw: (c: any) => void, brightness = 1) {
  const k = radius > 4 ? 4 / radius : 1;
  const w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k));
  const a = env.canvas('blurA', w, h);
  const b = env.canvas('blurB', w, h);
  a.ctx.save();
  a.ctx.setTransform(1, 0, 0, 1, 0, 0);
  a.ctx.clearRect(0, 0, w, h);
  a.ctx.scale(w / W, h / H);
  a.ctx.imageSmoothingQuality = 'medium';
  draw(a.ctx);
  a.ctx.restore();
  b.ctx.save();
  b.ctx.clearRect(0, 0, w, h);
  b.ctx.filter = `blur(${(radius * k).toFixed(2)}px)` + (brightness !== 1 ? ` brightness(${brightness})` : '');
  b.ctx.drawImage(a.canvas, 0, 0);
  b.ctx.restore();
  ctx.drawImage(b.canvas, 0, 0, W, H);
}

export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
}

/** Where a picture of the given size lands on a W×H canvas. */
export function boxFor(v: Visual, place: Placement, srcW: number, srcH: number, W: number, H: number): Box {
  const c = v.crop;
  const sw = srcW * (1 - (c?.l ?? 0) - (c?.r ?? 0));
  const sh = srcH * (1 - (c?.t ?? 0) - (c?.b ?? 0));
  const k = v.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  return { cx: place.x * W, cy: place.y * H, w: sw * k * place.scale, h: sh * k * place.scale, rotation: place.rotation };
}

function drawPicture(ctx: any, env: Env, key: string, v: Visual, place: Placement, alpha: number, W: number, H: number, decorate?: Overlay) {
  let pic = env.picture(key);
  if (!pic || alpha <= 0.001) return;
  const params = gradeParams(v);
  if (params) pic = env.grade(key, pic, params);
  const box = boxFor(v, place, pic.width, pic.height, W, H);
  if (box.w < 0.5 || box.h < 0.5) return;
  if (v.blur && v.blur > 0) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    blurred(ctx, env, v.blur * H * 0.04, W, H, (c) => paintPicture(c, pic!, v, box, W, H, decorate));
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  paintPicture(ctx, pic, v, box, W, H, decorate);
  ctx.restore();
}

function paintPicture(ctx: any, pic: Picture, v: Visual, box: Box, _W: number, H: number, decorate?: Overlay) {
  const crop = v.crop;
  const sx = pic.width * (crop?.l ?? 0);
  const sy = pic.height * (crop?.t ?? 0);
  const sw = pic.width * (1 - (crop?.l ?? 0) - (crop?.r ?? 0));
  const sh = pic.height * (1 - (crop?.t ?? 0) - (crop?.b ?? 0));
  ctx.save();
  ctx.translate(box.cx, box.cy);
  if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180);
  const radius = (decorate?.radius ?? 0) * Math.min(box.w, box.h) * 0.5;
  const outline = () => {
    const x = -box.w / 2, y = -box.h / 2;
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + box.w, y, x + box.w, y + box.h, radius);
    ctx.arcTo(x + box.w, y + box.h, x, y + box.h, radius);
    ctx.arcTo(x, y + box.h, x, y, radius);
    ctx.arcTo(x, y, x + box.w, y, radius);
    ctx.closePath();
  };
  if (decorate?.shadow) {
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${decorate.shadow})`;
    ctx.shadowBlur = H * 0.03;
    ctx.shadowOffsetY = H * 0.01;
    ctx.fillStyle = '#000';
    outline();
    ctx.fill();
    ctx.restore();
  }
  if (radius > 0) {
    ctx.save();
    outline();
    ctx.clip();
  }
  if (v.flipH || v.flipV) ctx.scale(v.flipH ? -1 : 1, v.flipV ? -1 : 1);
  ctx.drawImage(pic.image, sx, sy, sw, sh, -box.w / 2, -box.h / 2, box.w, box.h);
  if (radius > 0) ctx.restore();
  if (decorate?.borderWidth) {
    ctx.lineWidth = decorate.borderWidth * H;
    ctx.strokeStyle = decorate.borderColor ?? '#ffffff';
    outline();
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws a main-track clip including its background and fades, over black. */
function drawClip(ctx: any, env: Env, p: ProjectData, clip: Clip, t: number, W: number, H: number) {
  const key = 'c:' + clip.id;
  const alpha = fadeAt({ ...clip }, t);
  const local = t - clip.start;
  const place = placementAt(clip, local);
  const bg = clip.background;
  if (bg && bg !== 'black') {
    ctx.save();
    ctx.globalAlpha = alpha;
    if (bg === 'blur') {
      const pic = env.picture(key);
      if (pic) {
        const k = Math.max(W / pic.width, H / pic.height) * 1.12;
        blurred(ctx, env, H * 0.03, W, H, (c) => c.drawImage(pic.image, (W - pic.width * k) / 2, (H - pic.height * k) / 2, pic.width * k, pic.height * k), 0.65);
      }
    } else {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }
  drawPicture(ctx, env, key, clip, place, alpha * place.opacity, W, H);
}

function drawTransition(ctx: any, env: Env, p: ProjectData, tr: NonNullable<ReturnType<typeof activeAt>['transition']>, t: number, W: number, H: number) {
  const render = (name: string, clip: Clip | null) => {
    const c = env.canvas(name, W, H);
    c.ctx.save();
    c.ctx.fillStyle = p.background ?? '#000000';
    c.ctx.fillRect(0, 0, W, H);
    // Fades of the clip are measured inside its own range.
    if (clip) drawClip(c.ctx, env, p, clip, clamp(t, clip.start, clip.start + (clip.out - clip.in) / (clip.speed || 1)), W, H);
    c.ctx.restore();
    return c.canvas;
  };
  const a = render('trA', tr.from);
  const b = render('trB', tr.to);
  const u = tr.progress;
  const e = u * u * (3 - 2 * u);
  ctx.save();
  switch (tr.type) {
    case 'crossfade':
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = u;
      ctx.drawImage(b, 0, 0);
      break;
    case 'dipblack':
    case 'dipwhite': {
      ctx.drawImage(u < 0.5 ? a : b, 0, 0);
      ctx.globalAlpha = clamp(1 - Math.abs(u - 0.5) * 2, 0, 1);
      ctx.fillStyle = tr.type === 'dipblack' ? '#000' : '#fff';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'slideleft':
    case 'slideright':
    case 'slideup':
    case 'slidedown': {
      const dx = tr.type === 'slideleft' ? -1 : tr.type === 'slideright' ? 1 : 0;
      const dy = tr.type === 'slideup' ? -1 : tr.type === 'slidedown' ? 1 : 0;
      ctx.drawImage(a, dx * e * W, dy * e * H);
      ctx.drawImage(b, dx * (e - 1) * W, dy * (e - 1) * H);
      break;
    }
    case 'wipeleft':
    case 'wiperight': {
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      if (tr.type === 'wipeleft') ctx.rect(W * (1 - e), 0, W * e, H);
      else ctx.rect(0, 0, W * e, H);
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'circle': {
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * e + 0.01, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'zoom': {
      const sa = 1 + e * 0.9;
      const sb = 1 + (1 - e) * 0.9;
      ctx.drawImage(a, (W - W * sa) / 2, (H - H * sa) / 2, W * sa, H * sa);
      ctx.globalAlpha = clamp((u - 0.3) / 0.4, 0, 1);
      ctx.drawImage(b, (W - W * sb) / 2, (H - H * sb) / 2, W * sb, H * sb);
      break;
    }
    case 'blur': {
      const amount = (1 - Math.abs(u - 0.5) * 2) * H * 0.05;
      const both = (c: any) => {
        c.drawImage(a, 0, 0);
        c.globalAlpha = clamp((u - 0.3) / 0.4, 0, 1);
        c.drawImage(b, 0, 0);
      };
      if (amount > 0.3) blurred(ctx, env, amount, W, H, both);
      else both(ctx);
      break;
    }
    case 'spin': {
      const img = u < 0.5 ? a : b;
      const half = u < 0.5 ? u * 2 : (1 - u) * 2;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2);
      ctx.rotate((u < 0.5 ? 1 : -1) * half * half * Math.PI * 0.5);
      const s = 1 - half * 0.6;
      ctx.scale(s, s);
      ctx.drawImage(img, -W / 2, -H / 2);
      break;
    }
    default:
      ctx.drawImage(u < 0.5 ? a : b, 0, 0);
  }
  ctx.restore();
}

function drawOverlay(ctx: any, env: Env, o: Overlay, t: number, W: number, H: number) {
  const kind = o.kind ?? 'media';
  const local = t - o.start;
  const place = placementAt(o, local);
  const alpha = fadeAt(o, t) * place.opacity;
  if (alpha <= 0.001) return;
  const blend = o.blend && o.blend !== 'normal' ? (o.blend === 'add' ? 'lighter' : o.blend) : null;
  if (kind === 'media') {
    ctx.save();
    if (blend) ctx.globalCompositeOperation = blend;
    drawPicture(ctx, env, 'o:' + o.id, o, place, alpha, W, H, o);
    ctx.restore();
    return;
  }
  const w = (o.w ?? 0.3) * W * place.scale;
  const h = (o.h ?? 0.3) * H * place.scale;
  const cx = place.x * W;
  const cy = place.y * H;
  if (w < 1 || h < 1) return;
  if (kind === 'blur' || kind === 'pixelate') {
    // Censor region: redraw what is below it, blurred or in blocks.
    const x = Math.round(cx - w / 2), y = Math.round(cy - h / 2);
    const rw = Math.round(w), rh = Math.round(h);
    const amount = clamp(o.amount ?? 0.5, 0.05, 1);
    const copy = env.canvas('fx', W, H);
    copy.ctx.clearRect(0, 0, W, H);
    copy.ctx.drawImage(ctx.canvas, 0, 0);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    if (o.radius && o.radius >= 0.99) ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.rect(x, y, rw, rh);
    ctx.clip();
    if (kind === 'blur') {
      blurred(ctx, env, amount * H * 0.045, W, H, (c) => c.drawImage(copy.canvas, 0, 0));
    } else {
      const block = Math.max(2, amount * H * 0.06);
      const nx = Math.max(1, Math.round(rw / block)), ny = Math.max(1, Math.round(rh / block));
      const small = env.canvas('px', Math.ceil(W / 2), Math.ceil(H / 2));
      small.ctx.clearRect(0, 0, small.canvas.width, small.canvas.height);
      small.ctx.imageSmoothingEnabled = true;
      small.ctx.drawImage(copy.canvas, x, y, rw, rh, 0, 0, nx, ny);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small.canvas, 0, 0, nx, ny, x, y, rw, rh);
    }
    ctx.restore();
    return;
  }
  ctx.save();
  if (blend) ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  if (place.rotation) ctx.rotate((place.rotation * Math.PI) / 180);
  ctx.fillStyle = o.fill ?? '#ff4d4d';
  ctx.strokeStyle = o.borderColor ?? '#ffffff';
  ctx.lineWidth = (o.borderWidth ?? 0) * H;
  if (o.shadow) {
    ctx.shadowColor = `rgba(0,0,0,${o.shadow})`;
    ctx.shadowBlur = H * 0.025;
    ctx.shadowOffsetY = H * 0.008;
  }
  ctx.beginPath();
  if (kind === 'ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (kind === 'arrow') {
    const head = Math.min(w * 0.45, h);
    ctx.moveTo(-w / 2, -h * 0.18);
    ctx.lineTo(w / 2 - head, -h * 0.18);
    ctx.lineTo(w / 2 - head, -h / 2);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(w / 2 - head, h / 2);
    ctx.lineTo(w / 2 - head, h * 0.18);
    ctx.lineTo(-w / 2, h * 0.18);
    ctx.closePath();
  } else {
    const r = (o.radius ?? 0) * Math.min(w, h) * 0.5;
    ctx.moveTo(-w / 2 + r, -h / 2);
    ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, r);
    ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, r);
    ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, r);
    ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, r);
    ctx.closePath();
  }
  if (o.fill !== 'none') ctx.fill();
  if (o.borderWidth) ctx.stroke();
  ctx.restore();
}

export interface RenderOptions {
  windows?: TransitionWindow[];
  /** Title ids not to draw (for example the one being typed into). */
  hide?: Set<string>;
}

export function renderFrame(ctx: any, env: Env, p: ProjectData, t: number, W: number, H: number, opts: RenderOptions = {}) {
  const state = activeAt(p, t, opts.windows ?? transitionWindows(p));
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.fillStyle = p.background ?? '#000000';
  ctx.fillRect(0, 0, W, H);
  if (state.transition) drawTransition(ctx, env, p, state.transition, t, W, H);
  else if (state.clip) drawClip(ctx, env, p, state.clip, t, W, H);
  for (const o of state.overlays) drawOverlay(ctx, env, o, t, W, H);
  for (const title of p.titles) {
    if (t >= title.start - EPS && t < title.end - EPS && !opts.hide?.has(title.id)) drawTitle(ctx, title, t, W, H);
  }
  const style = p.captionStyle ?? DEFAULT_CAPTION_STYLE;
  for (const c of p.captions ?? []) {
    if (t >= c.start - EPS && t < c.end - EPS) drawCaption(ctx, c, style, t, W, H);
  }
  ctx.restore();
}
