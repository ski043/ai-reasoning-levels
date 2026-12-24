/**
 * The compositor. `renderFrame` draws one frame of a project on a 2D canvas.
 * The preview and the export both call this function, so they look the same.
 * All sizes are relative to the picture, so any canvas resolution works.
 */
import type { Caption, CaptionStyle, Clip, Effect, Media, ProjectData, Title } from './types.ts';
import { clamp, cuts, fadeAt, itemDuration, itemEnd, keyed, sourceTime } from './timeline.ts';
import { fontString } from './fonts.ts';
import { hexToRgb } from './pixels.ts';

export type Ctx = any; // CanvasRenderingContext2D in either environment
export interface Surface { canvas: any; ctx: Ctx }
export interface Drawable { img: any; w: number; h: number }

export interface RenderEnv {
  media(id: string): Media | undefined;
  /** Source frame of a clip with its colour operations applied, or null if not (yet) available. */
  frame(clip: Clip, sourceSeconds: number): Drawable | null;
  createSurface(w: number, h: number): Surface;
  /** Cache of scratch surfaces, owned by the environment. */
  surfaces: Map<string, Surface>;
}

export const DEFAULT_CAPTION: CaptionStyle = {
  x: 0.5, y: 0.86, size: 0.055, color: '#ffffff', font: 'Montserrat', weight: 700,
  strokeColor: '#000000', strokeWidth: 0.16, maxWidth: 0.8,
};

function surface(env: RenderEnv, key: string, w: number, h: number): Surface {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let s = env.surfaces.get(key);
  if (!s) { s = env.createSurface(w, h); env.surfaces.set(key, s); }
  if (s.canvas.width !== w || s.canvas.height !== h) { s.canvas.width = w; s.canvas.height = h; }
  s.ctx.setTransform(1, 0, 0, 1, 0, 0);
  s.ctx.globalAlpha = 1;
  s.ctx.globalCompositeOperation = 'source-over';
  s.ctx.imageSmoothingEnabled = true;
  s.ctx.imageSmoothingQuality = 'low';
  s.ctx.clearRect(0, 0, w, h);
  return s;
}

const easeOut = (u: number) => 1 - Math.pow(1 - u, 3);
const backOut = (u: number) => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);
const smooth = (u: number) => u * u * (3 - 2 * u);
const rgba = (hex: string, a: number) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };

/** Shrinks a source rectangle in halving steps, which gives a smooth blur when scaled up again. */
function downscale(env: RenderEnv, key: string, img: any, sx: number, sy: number, sw: number, sh: number, tw: number, th: number): Surface {
  tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
  let w = Math.max(tw, Math.round(sw / 2)), h = Math.max(th, Math.round(sh / 2));
  let step = 0;
  let s = surface(env, key + step, w, h);
  s.ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  while (w > tw || h > th) {
    const nw = Math.max(tw, Math.round(w / 2)), nh = Math.max(th, Math.round(h / 2));
    const next = surface(env, key + (++step), nw, nh);
    next.ctx.drawImage(s.canvas, 0, 0, w, h, 0, 0, nw, nh);
    s = next; w = nw; h = nh;
  }
  return s;
}

interface Anim { alpha: number; dx: number; dy: number; scale: number; reveal: number; blur: number }

/** Entrance and exit animation; dx/dy are parts of the picture size. */
function animation(t: number, start: number, end: number, animIn = 'none', animOut = 'none', dur = 0.4): Anim {
  const a: Anim = { alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1, blur: 0 };
  const d = Math.max(0.05, Math.min(dur, (end - start) / 2));
  const apply = (kind: string, u: number, leaving: boolean) => {
    if (kind === 'none' || u >= 1) return;
    u = clamp(u, 0, 1);
    const e = easeOut(u), inv = 1 - e;
    const fade = Math.min(1, u * 1.6);
    switch (kind) {
      case 'fade': a.alpha *= u; break;
      case 'slide-up': a.dy += inv * 0.12; a.alpha *= fade; break;
      case 'slide-down': a.dy -= inv * 0.12; a.alpha *= fade; break;
      case 'slide-left': a.dx += inv * (leaving ? -0.25 : 0.25); a.alpha *= fade; break;
      case 'slide-right': a.dx -= inv * (leaving ? -0.25 : 0.25); a.alpha *= fade; break;
      case 'pop': a.scale *= Math.max(0.01, 0.4 + 0.6 * backOut(u)); a.alpha *= fade; break;
      case 'zoom': a.scale *= 1 + inv * 0.6; a.alpha *= u; break;
      case 'typewriter': a.reveal *= u; break;
      case 'blur': a.blur = Math.max(a.blur, 1 - u); a.alpha *= u; break;
    }
  };
  if (animIn !== 'none') apply(animIn, (t - start) / (animIn === 'typewriter' ? Math.max(d, Math.min(1.5, (end - start) * 0.6)) : d), false);
  if (animOut !== 'none') apply(animOut, (end - t) / d, true);
  return a;
}

export interface Box { cx: number; cy: number; w: number; h: number; rotation: number }

/** Where a clip is drawn on a W x H picture at time t (before entrance animations). */
export function clipBox(c: Clip, m: Pick<Media, 'width' | 'height'>, W: number, H: number, t: number): Box {
  const local = t - c.start;
  const cr = c.crop;
  const mw = (m.width || W) * (1 - (cr ? cr.l + cr.r : 0));
  const mh = (m.height || H) * (1 - (cr ? cr.t + cr.b : 0));
  const fit = c.fit === 'cover' ? Math.max(W / mw, H / mh) : Math.min(W / mw, H / mh);
  const kf = c.keyframes;
  let scale = fit * keyed(kf?.scale, local, c.scale ?? 1);
  let x = keyed(kf?.x, local, c.x ?? 0) * W, y = keyed(kf?.y, local, c.y ?? 0) * H;
  const motion = c.motion;
  if (motion && motion !== 'none') {
    const amt = c.motionAmount ?? 0.15;
    const u = clamp(local / itemDuration(c), 0, 1);
    if (motion === 'zoom-in') scale *= 1 + amt * u;
    else if (motion === 'zoom-out') scale *= 1 + amt * (1 - u);
    else {
      scale *= 1 + amt;
      const s = (0.5 - u) * amt;
      if (motion === 'pan-left') x += s * mw * fit;
      if (motion === 'pan-right') x -= s * mw * fit;
      if (motion === 'pan-up') y += s * mh * fit;
      if (motion === 'pan-down') y -= s * mh * fit;
    }
  }
  return { cx: W / 2 + x, cy: H / 2 + y, w: mw * scale, h: mh * scale, rotation: keyed(kf?.rotation, local, c.rotation ?? 0) };
}

function roundedPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (r > 0) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** Draws one clip onto ctx. `alpha` is applied on top of the clip's own opacity. */
function drawClip(env: RenderEnv, ctx: Ctx, W: number, H: number, c: Clip, t: number, alpha: number) {
  const m = env.media(c.mediaId);
  if (!m) return;
  const fr = env.frame(c, sourceTime(c, t));
  if (!fr) return;
  const anim = animation(t, c.start, itemEnd(c), c.animIn, c.animOut, c.animDur ?? 0.5);
  const local = t - c.start;
  const opacity = clamp(keyed(c.keyframes?.opacity, local, c.opacity ?? 1), 0, 1) * anim.alpha * alpha;
  if (opacity <= 0.001) return;
  const box = clipBox(c, m, W, H, t);
  const cr = c.crop;
  const sx = cr ? cr.l * fr.w : 0, sy = cr ? cr.t * fr.h : 0;
  const sw = fr.w * (1 - (cr ? cr.l + cr.r : 0)), sh = fr.h * (1 - (cr ? cr.t + cr.b : 0));

  if (c.bgBlur) {
    const s = Math.max(W / sw, H / sh);
    const vw = W / s, vh = H / s;
    const tiny = downscale(env, 'bg', fr.img, sx + (sw - vw) / 2, sy + (sh - vh) / 2, vw, vh, 32, (32 * H) / W);
    const mid = surface(env, 'bgmid', W / 6, H / 6);
    mid.ctx.drawImage(tiny.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.drawImage(mid.canvas, 0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  let w = box.w * anim.scale, h = box.h * anim.scale;
  let cx = box.cx + anim.dx * W, cy = box.cy + anim.dy * H;
  const plain = !box.rotation && !c.flipH && !c.flipV;
  if (plain) {
    // align to whole pixels so unscaled video stays sharp
    const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2);
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    cx = x0 + w / 2; cy = y0 + h / 2;
  }

  let img = fr.img, isx = sx, isy = sy, isw = sw, ish = sh;
  const blur = Math.max(c.color?.blur ?? 0, anim.blur);
  if (blur > 0.01) {
    const k = 1 + blur * (H / 24);
    const s = downscale(env, 'cblur', fr.img, sx, sy, sw, sh, Math.max(2, w / k), Math.max(2, h / k));
    img = s.canvas; isx = 0; isy = 0; isw = s.canvas.width; ish = s.canvas.height;
  }

  const radius = (c.radius ?? 0) * Math.min(w, h);
  ctx.save();
  ctx.translate(cx, cy);
  if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180);
  ctx.globalAlpha = opacity;
  if (c.shadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = H * 0.035;
    ctx.shadowOffsetY = H * 0.012;
    ctx.fillStyle = '#000';
    roundedPath(ctx, -w / 2, -h / 2, w, h, radius);
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  if (radius > 0) { roundedPath(ctx, -w / 2, -h / 2, w, h, radius); ctx.clip(); }
  if (c.blend && c.blend !== 'normal') ctx.globalCompositeOperation = c.blend;
  if (c.flipH || c.flipV) ctx.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
  ctx.drawImage(img, isx, isy, isw, ish, -w / 2, -h / 2, w, h);
  ctx.restore();
  if (c.border && c.border.width > 0) {
    ctx.strokeStyle = c.border.color;
    ctx.lineWidth = c.border.width * H;
    roundedPath(ctx, -w / 2, -h / 2, w, h, radius);
    ctx.stroke();
  }
  ctx.restore();
}

/** A clip of the main track on an opaque background, including its fade from/to black. */
function drawMain(env: RenderEnv, ctx: Ctx, W: number, H: number, bg: string, c: Clip, t: number) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  drawClip(env, ctx, W, H, c, t, 1);
  const f = fadeAt(t, c.start, itemEnd(c), c.fadeIn, c.fadeOut);
  if (f < 1) {
    ctx.fillStyle = `rgba(0,0,0,${1 - f})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawTransition(env: RenderEnv, ctx: Ctx, W: number, H: number, bg: string, type: string, a: Clip, b: Clip, p: number, t: number) {
  const A = surface(env, 'trA', W, H), B = surface(env, 'trB', W, H);
  drawMain(env, A.ctx, W, H, bg, a, t);
  drawMain(env, B.ctx, W, H, bg, b, t);
  const e = smooth(p);
  ctx.save();
  switch (type) {
    case 'fade-black':
    case 'fade-white': {
      ctx.drawImage(p < 0.5 ? A.canvas : B.canvas, 0, 0);
      const k = p < 0.5 ? p * 2 : (1 - p) * 2;
      ctx.globalAlpha = k;
      ctx.fillStyle = type === 'fade-white' ? '#fff' : '#000';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'wipe-left':
    case 'wipe-right':
    case 'wipe-up':
    case 'circle': {
      ctx.drawImage(A.canvas, 0, 0);
      ctx.beginPath();
      if (type === 'wipe-left') ctx.rect(W * (1 - e), 0, W * e, H);
      else if (type === 'wipe-right') ctx.rect(0, 0, W * e, H);
      else if (type === 'wipe-up') ctx.rect(0, H * (1 - e), W, H * e);
      else ctx.arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * e, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(B.canvas, 0, 0);
      break;
    }
    case 'slide-left':
    case 'slide-up':
    case 'push-left': {
      ctx.drawImage(A.canvas, type === 'push-left' ? Math.round(-W * e) : 0, 0);
      if (type === 'slide-up') ctx.drawImage(B.canvas, 0, Math.round(H * (1 - e)));
      else ctx.drawImage(B.canvas, Math.round(W * (1 - e)), 0);
      break;
    }
    case 'zoom': {
      const sa = 1 + e * 0.5, sb = 1.35 - e * 0.35;
      ctx.drawImage(A.canvas, (W - W * sa) / 2, (H - H * sa) / 2, W * sa, H * sa);
      ctx.globalAlpha = e;
      ctx.drawImage(B.canvas, (W - W * sb) / 2, (H - H * sb) / 2, W * sb, H * sb);
      break;
    }
    case 'blur': {
      const k = 1 + Math.sin(Math.PI * p) * (H / 22);
      const sa = downscale(env, 'trbA', A.canvas, 0, 0, W, H, W / k, H / k);
      const sb = downscale(env, 'trbB', B.canvas, 0, 0, W, H, W / k, H / k);
      ctx.drawImage(sa.canvas, 0, 0, W, H);
      ctx.globalAlpha = e;
      ctx.drawImage(sb.canvas, 0, 0, W, H);
      break;
    }
    default: // dissolve
      ctx.drawImage(A.canvas, 0, 0);
      ctx.globalAlpha = p;
      ctx.drawImage(B.canvas, 0, 0);
  }
  ctx.restore();
}

function drawEffect(env: RenderEnv, ctx: Ctx, W: number, H: number, fx: Effect, t: number) {
  const ease = fx.ease ?? (fx.type === 'zoom' || fx.type === 'spotlight' ? 0.35 : 0);
  let k = 1;
  if (ease > 0) k = smooth(clamp(Math.min((t - fx.start) / ease, (fx.end - t) / ease), 0, 1));
  const w = fx.w * W, h = fx.h * H, x = fx.x * W - w / 2, y = fx.y * H - h / 2;
  const amount = fx.amount ?? 0.6;
  const color = fx.color ?? '#ffdd00';
  const rot = ((fx.rotation ?? 0) * Math.PI) / 180;
  ctx.save();
  switch (fx.type) {
    case 'blur':
    case 'pixelate': {
      const bx = clamp(Math.round(x), 0, W - 1), by = clamp(Math.round(y), 0, H - 1);
      const bw = clamp(Math.round(x + w) - bx, 1, W - bx), bh = clamp(Math.round(y + h) - by, 1, H - by);
      const block = 1 + amount * (H / (fx.type === 'blur' ? 22 : 16));
      const s = downscale(env, 'fx', ctx.canvas, bx, by, bw, bh, bw / block, bh / block);
      ctx.beginPath(); ctx.rect(bx, by, bw, bh); ctx.clip();
      if (fx.type === 'pixelate') ctx.imageSmoothingEnabled = false;
      ctx.drawImage(s.canvas, 0, 0, s.canvas.width, s.canvas.height, bx, by, bw, bh);
      break;
    }
    case 'spotlight': {
      ctx.fillStyle = `rgba(0,0,0,${amount * k})`;
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.ellipse(fx.x * W, fx.y * H, w / 2, h / 2, rot, 0, Math.PI * 2);
      ctx.fill('evenodd');
      break;
    }
    case 'zoom': {
      if (k <= 0) break;
      const part = 1 + (clamp(fx.w, 0.05, 1) - 1) * k;
      const sw = W * part, sh = H * part;
      const sx = clamp(W * (0.5 + (fx.x - 0.5) * k) - sw / 2, 0, W - sw);
      const sy = clamp(H * (0.5 + (fx.y - 0.5) * k) - sh / 2, 0, H - sh);
      const copy = surface(env, 'zoomfx', W, H);
      copy.ctx.drawImage(ctx.canvas, 0, 0);
      ctx.drawImage(copy.canvas, sx, sy, sw, sh, 0, 0, W, H);
      break;
    }
    case 'rect':
    case 'ellipse': {
      ctx.globalAlpha = k;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, amount * H * 0.02);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (fx.type === 'rect') {
        ctx.translate(fx.x * W, fx.y * H); ctx.rotate(rot);
        ctx.roundRect(-w / 2, -h / 2, w, h, ctx.lineWidth);
      } else ctx.ellipse(fx.x * W, fx.y * H, w / 2, h / 2, rot, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'arrow': {
      // points to the right, rotate to aim
      const thick = Math.max(2, amount * H * 0.04);
      const head = Math.min(w * 0.5, thick * 2.6);
      ctx.translate(fx.x * W, fx.y * H);
      ctx.rotate(rot);
      ctx.globalAlpha = k;
      ctx.fillStyle = color;
      ctx.shadowColor = 'rgba(0,0,0,0.4)';
      ctx.shadowBlur = H * 0.012;
      ctx.beginPath();
      ctx.moveTo(-w / 2, -thick / 2);
      ctx.lineTo(w / 2 - head, -thick / 2);
      ctx.lineTo(w / 2 - head, -thick * 1.35);
      ctx.lineTo(w / 2, 0);
      ctx.lineTo(w / 2 - head, thick * 1.35);
      ctx.lineTo(w / 2 - head, thick / 2);
      ctx.lineTo(-w / 2, thick / 2);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'highlight': {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = k * clamp(amount, 0, 1);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
      break;
    }
    case 'progress': {
      const u = clamp((t - fx.start) / Math.max(0.001, fx.end - fx.start), 0, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w * u, h);
      break;
    }
  }
  ctx.restore();
}

export interface TextLayout { lines: string[]; widths: number[]; width: number; height: number; px: number; lineH: number }

export function layoutText(ctx: Ctx, tt: Title, W: number, H: number): TextLayout {
  const px = Math.max(1, tt.size * H);
  ctx.font = fontString(tt.font, tt.weight ?? 800, !!tt.italic, px);
  ctx.letterSpacing = `${(tt.letterSpacing ?? 0) * px}px`;
  const max = (tt.maxWidth ?? 0.92) * W;
  const lines: string[] = [];
  const text = tt.uppercase ? tt.text.toUpperCase() : tt.text;
  for (const raw of text.split('\n')) {
    let line = '';
    for (const word of raw.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > max) { lines.push(line); line = word; }
      else line = next;
    }
    lines.push(line);
  }
  const widths = lines.map((l) => ctx.measureText(l).width);
  const lineH = px * (tt.lineHeight ?? 1.18);
  return { lines, widths, width: Math.max(1, ...widths), height: lineH * lines.length, px, lineH };
}

export function drawText(ctx: Ctx, W: number, H: number, tt: Title, t: number) {
  if (!tt.text) return;
  const local = t - tt.start;
  const anim = animation(t, tt.start, tt.end, tt.animIn, tt.animOut, tt.animDur ?? 0.4);
  const kf = tt.keyframes;
  const alpha = clamp(keyed(kf?.opacity, local, tt.opacity ?? 1), 0, 1) * anim.alpha;
  if (alpha <= 0.001) return;
  ctx.save();
  const L = layoutText(ctx, tt, W, H);
  const x = keyed(kf?.x, local, tt.x) * W + anim.dx * W;
  const y = keyed(kf?.y, local, tt.y) * H + anim.dy * H;
  const scale = keyed(kf?.scale, local, 1) * anim.scale;
  const rot = keyed(kf?.rotation, local, tt.rotation ?? 0);
  ctx.translate(x, y);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;
  const align = tt.align ?? 'center';
  const { px, lineH } = L;

  if (tt.bg && tt.bg.opacity > 0) {
    const pad = tt.bg.pad * px;
    ctx.fillStyle = rgba(tt.bg.color, tt.bg.opacity);
    ctx.beginPath();
    ctx.roundRect(-L.width / 2 - pad * 1.4, -L.height / 2 - pad, L.width + pad * 2.8, L.height + pad * 2, tt.bg.radius * px);
    ctx.fill();
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const totalChars = L.lines.reduce((n, l) => n + [...l].length, 0);
  let shown = anim.reveal < 1 ? Math.floor(totalChars * anim.reveal) : Infinity;
  let activeWord = -1;
  if (tt.highlightColor) {
    const words = L.lines.join(' ').split(' ').filter(Boolean);
    const weights = words.map((w) => w.length + 2);
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    const u = clamp((t - tt.start) / Math.max(0.001, tt.end - tt.start), 0, 0.9999) * total;
    for (let i = 0; i < words.length; i++) { acc += weights[i]; if (u < acc) { activeWord = i; break; } }
  }

  let wordNo = 0;
  L.lines.forEach((line, i) => {
    const full = L.widths[i];
    const lx = align === 'left' ? -L.width / 2 : align === 'right' ? L.width / 2 - full : -full / 2;
    const ly = -L.height / 2 + lineH * (i + 0.5);
    let text = line;
    if (shown !== Infinity) {
      const chars = [...line];
      text = chars.slice(0, Math.max(0, shown)).join('');
      shown = Math.max(0, shown - chars.length);
    }
    const stroke = tt.strokeWidth && tt.strokeWidth > 0;
    if (tt.shadow) {
      ctx.save();
      ctx.shadowColor = tt.shadow.color;
      // shadow settings ignore the transform, so scale them by hand
      ctx.shadowBlur = tt.shadow.blur * px * scale;
      ctx.shadowOffsetX = tt.shadow.x * px * scale;
      ctx.shadowOffsetY = tt.shadow.y * px * scale;
      if (stroke) {
        ctx.strokeStyle = tt.strokeColor ?? '#000';
        ctx.lineWidth = tt.strokeWidth! * px;
        ctx.strokeText(text, lx, ly);
      } else {
        ctx.fillStyle = tt.color;
        ctx.fillText(text, lx, ly);
      }
      ctx.restore();
    }
    if (stroke) {
      ctx.strokeStyle = tt.strokeColor ?? '#000';
      ctx.lineWidth = tt.strokeWidth! * px;
      ctx.strokeText(text, lx, ly);
    }
    ctx.fillStyle = tt.color;
    ctx.fillText(text, lx, ly);
    if (tt.highlightColor) {
      let prefix = '';
      for (const word of text.split(' ')) {
        if (word) {
          if (wordNo === activeWord) {
            ctx.fillStyle = tt.highlightColor;
            ctx.fillText(word, lx + (prefix ? ctx.measureText(prefix).width : 0), ly);
          }
          wordNo++;
        }
        prefix += `${word} `;
      }
    }
  });
  ctx.restore();
}

export function captionTitle(c: Caption, style: CaptionStyle | undefined, W: number, H: number): Title {
  const t = { ...DEFAULT_CAPTION, ...(style ?? {}), id: c.id, text: c.text, start: c.start, end: c.end };
  // Text sizes are relative to the height; captions follow the shorter side, so tall videos stay readable.
  return { ...t, size: t.size * Math.min(1, W / H) };
}

const activeAt = (start: number, end: number, t: number) => t >= start - 1e-6 && t < end - 1e-6;

export function renderFrame(env: RenderEnv, ctx: Ctx, W: number, H: number, p: ProjectData, t: number) {
  const bg = p.background || '#000000';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  if (!p.tracks?.v1?.hidden) {
    const cut = cuts(p.clips).find((c) => activeAt(c.from, c.to, t));
    if (cut) {
      drawTransition(env, ctx, W, H, bg, cut.transition.type, cut.a, cut.b, clamp((t - cut.from) / (cut.to - cut.from), 0, 1), t);
    } else {
      const c = p.clips.find((c) => activeAt(c.start, itemEnd(c), t));
      if (c) drawMain(env, ctx, W, H, bg, c, t);
    }
  }

  const overlays = (p.overlays ?? [])
    .filter((c) => activeAt(c.start, itemEnd(c), t) && !p.tracks?.[`v${(c.lane ?? 1) + 1}`]?.hidden)
    .sort((a, b) => (a.lane ?? 1) - (b.lane ?? 1) || a.start - b.start);
  for (const c of overlays) {
    drawClip(env, ctx, W, H, c, t, fadeAt(t, c.start, itemEnd(c), c.fadeIn, c.fadeOut));
  }

  if (!p.tracks?.fx?.hidden) {
    for (const fx of p.effects ?? []) if (activeAt(fx.start, fx.end, t)) drawEffect(env, ctx, W, H, fx, t);
  }

  if (!p.tracks?.titles?.hidden) {
    const titles = p.titles.filter((x) => activeAt(x.start, x.end, t)).sort((a, b) => (a.lane ?? 0) - (b.lane ?? 0));
    for (const tt of titles) drawText(ctx, W, H, tt, t);
  }
  if (!p.tracks?.captions?.hidden) {
    for (const c of p.captions ?? []) if (activeAt(c.start, c.end, t)) drawText(ctx, W, H, captionTitle(c, p.captionStyle, W, H), t);
  }
  ctx.restore();
}

/** The clips whose pictures are needed to draw time t. */
export function clipsAt(p: ProjectData, t: number): Clip[] {
  const list: Clip[] = [];
  if (!p.tracks?.v1?.hidden) {
    const cut = cuts(p.clips).find((c) => activeAt(c.from, c.to, t));
    if (cut) list.push(cut.a, cut.b);
    else {
      const c = p.clips.find((c) => activeAt(c.start, itemEnd(c), t));
      if (c) list.push(c);
    }
  }
  for (const c of p.overlays ?? []) if (activeAt(c.start, itemEnd(c), t)) list.push(c);
  return list;
}

/** How much larger than "fit" a clip can ever be drawn, to choose the decoding resolution. */
export function maxScale(c: Clip, p: ProjectData): number {
  let s = c.scale ?? 1;
  for (const k of c.keyframes?.scale ?? []) s = Math.max(s, k.v);
  if (c.motion && c.motion !== 'none') s *= 1 + (c.motionAmount ?? 0.15);
  let zoom = 1;
  for (const e of p.effects ?? []) {
    if (e.type === 'zoom' && e.start < itemEnd(c) && e.end > c.start) zoom = Math.max(zoom, 1 / clamp(e.w, 0.25, 1));
  }
  return s * zoom;
}
