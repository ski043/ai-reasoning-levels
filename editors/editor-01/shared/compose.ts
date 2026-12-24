import type { Clip, Graphic, ProjectBody } from './types.ts';
import { mainAt, overlaysAt, activeAt, arr, clamp, num, fadeAt, animated, clipDur, trackState } from './timeline.ts';
import { drawTitle, drawCaption, animState, roundRect } from './text.ts';
import { rgba } from './color.ts';

/** The one and only picture compositor. The browser runs it on a <canvas>, the
 *  export runs it on a Skia canvas, so both draw the same picture. */
type Ctx = any;
export interface Env { createCanvas(w: number, h: number): any }
export interface Picture { img: any; w: number; h: number }
export type GetPicture = (clip: Clip) => Picture | null;

export const TRANSITIONS: [string, string][] = [
  ['dissolve', 'Dissolve'], ['black', 'Dip to black'], ['white', 'Dip to white'],
  ['pushLeft', 'Push left'], ['pushRight', 'Push right'], ['pushUp', 'Push up'], ['pushDown', 'Push down'],
  ['wipeLeft', 'Wipe left'], ['wipeRight', 'Wipe right'], ['wipeUp', 'Wipe up'], ['wipeDown', 'Wipe down'],
  ['iris', 'Iris'], ['clock', 'Clock'], ['zoom', 'Zoom through'], ['whip', 'Whip pan'], ['spin', 'Spin'], ['blinds', 'Blinds'], ['glitch', 'Glitch'],
];
export const BLENDS: [string, string][] = [['source-over', 'Normal'], ['screen', 'Screen'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['lighten', 'Lighten'], ['darken', 'Darken'], ['lighter', 'Add'], ['difference', 'Difference']];
export const MOTIONS: [string, string][] = [['none', 'None'], ['in', 'Zoom in'], ['out', 'Zoom out'], ['left', 'Pan left'], ['right', 'Pan right'], ['up', 'Pan up'], ['down', 'Pan down']];

const cropOf = (c: Clip) => {
  const k = c.crop || ({} as any);
  const l = clamp(num(k.l, 0), 0, 0.95), t = clamp(num(k.t, 0), 0, 0.95);
  return { l, t, r: clamp(num(k.r, 0), 0, 0.98 - l), b: clamp(num(k.b, 0), 0, 0.98 - t) };
};

/** Size in output pixels of the (cropped) picture at scale 1. */
export function baseBox(c: Clip, mw: number, mh: number, W: number, H: number) {
  const k = cropOf(c), cw = mw * (1 - k.l - k.r), ch = mh * (1 - k.t - k.b);
  const s = c.fit === 'fill' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
  return { w: cw * s, h: ch * s, s };
}
/** The largest scale a clip reaches, used to pick a decoding size. */
export function peakScale(c: Clip) {
  let m = Math.max(0.01, num(c.scale, 1));
  const k = c.keyframes?.scale;
  if (Array.isArray(k) && k.length) m = Math.max(0.01, ...k.map((x) => x.v));
  if (c.motion && c.motion !== 'none') m *= 1 + num(c.motionAmount, 0.15);
  return m;
}

const scratch = new WeakMap<object, Map<string, any>>();
function temp(env: Env, name: string, w: number, h: number) {
  let m = scratch.get(env); if (!m) scratch.set(env, (m = new Map()));
  let c = m.get(name);
  if (!c || c.width !== w || c.height !== h) { c = env.createCanvas(w, h); m.set(name, c); }
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.imageSmoothingEnabled = true;
  return { c, x };
}
function noise(env: Env) {
  let m = scratch.get(env); if (!m) scratch.set(env, (m = new Map()));
  let c = m.get('noise');
  if (!c) {
    c = env.createCanvas(256, 256); const x = c.getContext('2d'), d = x.getImageData(0, 0, 256, 256);
    let s = 12345;
    for (let i = 0; i < d.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const v = (s >> 16) & 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0); m.set('noise', c);
  }
  return c;
}

export interface Placement { cx: number; cy: number; w: number; h: number; rot: number; scale: number }
/** Where a clip sits, before entrance animations. The editor draws its handles from this. */
export function placeClip(c: Clip, mw: number, mh: number, t: number, W: number, H: number): Placement {
  const rel = t - c.start, b = baseBox(c, mw, mh, W, H), s = Math.max(0, animated(c, 'scale', rel, num(c.scale, 1)));
  return { cx: animated(c, 'x', rel, num(c.x, 0.5)) * W, cy: animated(c, 'y', rel, num(c.y, 0.5)) * H, w: b.w * s, h: b.h * s, scale: s, rot: animated(c, 'rotation', rel, num(c.rotation, 0)) };
}

function drawClip(ctx: Ctx, env: Env, c: Clip, pic: Picture | null, t: number, W: number, H: number, main: boolean) {
  if (!pic || !pic.w || !pic.h) return;
  const dur = clipDur(c), rel = clamp(t - c.start, 0, dur);
  const st = main ? animState({ animIn: c.animIn, animOut: c.animOut }, rel, dur) : animState(c, rel, dur);
  const fade = main ? fadeAt(t - c.start < 0 ? 0 : rel, dur, c.fadeIn, c.fadeOut) : 1;
  const alpha = clamp(animated(c, 'opacity', rel, num(c.opacity, 1)), 0, 1) * st.alpha * fade;
  if (alpha <= 0.0005) return;
  ctx.save();
  const iw = pic.img.videoWidth || pic.img.naturalWidth || pic.img.width, ih = pic.img.videoHeight || pic.img.naturalHeight || pic.img.height;
  if (main && c.background === 'color' && c.backgroundColor) { ctx.globalAlpha = fade; ctx.fillStyle = c.backgroundColor; ctx.fillRect(0, 0, W, H); }
  if (main && c.background === 'blur') {
    const a = Math.max(W / pic.w, H / pic.h) * 1.1, sw = Math.min(1, W / (pic.w * a)), sh = Math.min(1, H / (pic.h * a));
    let prev = temp(env, 'bg0', Math.max(8, Math.round((W / H) * 160)), 160);
    prev.x.drawImage(pic.img, ((1 - sw) / 2) * iw, ((1 - sh) / 2) * ih, sw * iw, sh * ih, 0, 0, prev.c.width, prev.c.height);
    for (const [n, h] of [['bg1', 60], ['bg2', 24], ['bg3', 48], ['bg4', 120], ['bg5', 270]] as [string, number][]) {
      const q = temp(env, n, Math.max(4, Math.round((W / H) * h)), h); q.x.drawImage(prev.c, 0, 0, q.c.width, q.c.height); prev = q;
    }
    ctx.globalAlpha = fade; ctx.drawImage(prev.c, 0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0, 0, W, H);
  }
  const P = placeClip(c, pic.w, pic.h, c.start + rel, W, H), k = cropOf(c);
  let { w, h, cx, cy } = P;
  if (c.motion && c.motion !== 'none') {
    const am = num(c.motionAmount, 0.15), p = dur > 0 ? rel / dur : 0;
    const z = c.motion === 'in' ? 1 + am * p : c.motion === 'out' ? 1 + am * (1 - p) : 1 + am;
    const off = (p - 0.5) * am;
    if (c.motion === 'left') cx -= off * w; if (c.motion === 'right') cx += off * w;
    if (c.motion === 'up') cy -= off * h; if (c.motion === 'down') cy += off * h;
    w *= z; h *= z;
  }
  w *= st.scale; h *= st.scale; cx += st.dx * W; cy += st.dy * H;
  const rot = P.rot + st.rot;
  const sx = k.l * iw, sy = k.t * ih, sw = (1 - k.l - k.r) * iw, sh = (1 - k.t - k.b) * ih;
  let x = -w / 2, y = -h / 2;
  if (rot === 0) { // keep unrotated pictures on whole pixels: sharp, and no seams
    const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2), x1 = Math.round(cx + w / 2), y1 = Math.round(cy + h / 2);
    w = Math.max(1, x1 - x0); h = Math.max(1, y1 - y0); cx = x0 + w / 2; cy = y0 + h / 2; x = -w / 2; y = -h / 2;
  }
  ctx.translate(cx, cy);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (c.blend && c.blend !== 'source-over') ctx.globalCompositeOperation = c.blend;
  ctx.globalAlpha = alpha;
  if (st.wipe < 1) { ctx.beginPath(); ctx.rect(x, y, w * st.wipe, h); ctx.clip(); }
  const circle = c.shape === 'circle', r = circle ? Math.min(w, h) / 2 : num(c.radius, 0) * Math.min(w, h) * 0.5;
  const outline = () => { if (circle) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.closePath(); } else roundRect(ctx, x, y, w, h, r); };
  const shadow = num(c.shadow, 0), bw = num(c.borderWidth, 0) * H;
  if (shadow > 0) {
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = shadow * H * 0.08; ctx.shadowOffsetY = shadow * H * 0.015;
    ctx.fillStyle = '#000'; outline(); ctx.fill(); ctx.restore();
  }
  ctx.save();
  if (r > 0) { outline(); ctx.clip(); }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (c.flipH || c.flipV) ctx.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
  ctx.drawImage(pic.img, sx, sy, sw, sh, x, y, w, h);
  const vg = num(c.color?.vignette, 0), gr = num(c.color?.grain, 0);
  if (vg > 0) {
    const R = Math.hypot(w, h) / 2, g = ctx.createRadialGradient(0, 0, R * (0.75 - 0.35 * vg), 0, 0, R);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.85 * vg})`); ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  }
  if (gr > 0) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    const n = noise(env), f = Math.floor(rel * 24), cell = Math.max(64, H * 0.24), ox = ((f * 97) % 256) / 256 * cell, oy = ((f * 61) % 256) / 256 * cell;
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = alpha * gr * 0.4;
    for (let yy = y - oy; yy < y + h; yy += cell) for (let xx = x - ox; xx < x + w; xx += cell) ctx.drawImage(n, xx, yy, cell, cell);
    ctx.restore();
  }
  ctx.restore();
  if (bw > 0) { ctx.strokeStyle = c.borderColor || '#ffffff'; ctx.lineWidth = bw; outline(); ctx.stroke(); }
  ctx.restore();
}

export function drawTransition(ctx: Ctx, type: string, p: number, A: any, B: any, W: number, H: number) {
  const e = p * p * (3 - 2 * p);
  const img = (c: any, x = 0, y = 0, w = W, h = H) => ctx.drawImage(c, x, y, w, h);
  const clipB = (path: () => void) => { img(A); ctx.save(); ctx.beginPath(); path(); ctx.clip(); img(B); ctx.restore(); };
  ctx.save();
  switch (type) {
    case 'black': case 'white': {
      const first = p < 0.5; img(first ? A : B);
      ctx.fillStyle = type === 'black' ? '#000' : '#fff'; ctx.globalAlpha = first ? p * 2 : 2 - p * 2; ctx.fillRect(0, 0, W, H); break;
    }
    case 'pushLeft': img(A, -e * W); img(B, W - e * W); break;
    case 'pushRight': img(A, e * W); img(B, e * W - W); break;
    case 'pushUp': img(A, 0, -e * H); img(B, 0, H - e * H); break;
    case 'pushDown': img(A, 0, e * H); img(B, 0, e * H - H); break;
    case 'wipeLeft': clipB(() => ctx.rect(W * (1 - e), 0, W * e, H)); break;
    case 'wipeRight': clipB(() => ctx.rect(0, 0, W * e, H)); break;
    case 'wipeUp': clipB(() => ctx.rect(0, H * (1 - e), W, H * e)); break;
    case 'wipeDown': clipB(() => ctx.rect(0, 0, W, H * e)); break;
    case 'iris': clipB(() => ctx.arc(W / 2, H / 2, Math.max(0.01, (Math.hypot(W, H) / 2) * e), 0, Math.PI * 2)); break;
    case 'clock': clipB(() => { ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, p) * Math.PI * 2); ctx.closePath(); }); break;
    case 'blinds': clipB(() => { for (let i = 0; i < 10; i++) ctx.rect((i * W) / 10, 0, (W / 10) * e + (e > 0.999 ? 1 : 0), H); }); break;
    case 'zoom': {
      const za = 1 + e * 1.5, zb = 0.6 + 0.4 * e;
      ctx.globalAlpha = 1; img(B, (W - W * zb) / 2, (H - H * zb) / 2, W * zb, H * zb);
      ctx.globalAlpha = 1 - e; img(A, (W - W * za) / 2, (H - H * za) / 2, W * za, H * za); break;
    }
    case 'whip': {
      const n = 8, v = Math.sin(p * Math.PI) * 0.12;
      for (let i = 0; i < n; i++) { ctx.globalAlpha = 1 / (i + 1); const o = -e * W + (i / (n - 1) - 0.5) * v * W; img(A, o); img(B, o + W); }
      break;
    }
    case 'spin': {
      const first = p < 0.5, q = first ? p * 2 : 2 - p * 2, z = 1 + q * 0.6;
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.translate(W / 2, H / 2); ctx.rotate((first ? 1 : -1) * q * q * 1.2); ctx.scale(z, z); ctx.globalAlpha = 1 - q * 0.7; img(first ? A : B, -W / 2, -H / 2); break;
    }
    case 'glitch': {
      img(p < 0.5 ? A : B); const amt = Math.sin(p * Math.PI), f = Math.floor(p * 14);
      for (let i = 0; i < 14; i++) {
        const r = Math.abs(Math.sin((i + 1) * 12.9898 + f * 78.233) * 43758.5453) % 1, y = Math.round((i * H) / 14), h = Math.ceil(H / 14);
        if (r < amt * 0.8) ctx.drawImage(r < p ? B : A, 0, y, W, h, (r - 0.4) * amt * W * 0.25, y, W, h);
      }
      break;
    }
    default: img(A); ctx.globalAlpha = p; img(B);
  }
  ctx.restore();
}

export const GRAPHICS: [string, string][] = [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['line', 'Line'], ['arrow', 'Arrow'], ['star', 'Star'], ['progress', 'Progress bar'], ['blur', 'Blur area'], ['pixelate', 'Pixelate area'], ['spotlight', 'Spotlight']];

function drawGraphic(ctx: Ctx, env: Env, g: Graphic, t: number, W: number, H: number) {
  const rel = t - g.start, dur = g.end - g.start, s = animState(g, rel, dur);
  const alpha = s.alpha * clamp(animated(g, 'opacity', rel, num(g.opacity, 1)), 0, 1);
  if (alpha <= 0.001) return;
  const k = s.scale * animated(g, 'scale', rel, 1);
  const w = Math.abs(num(g.w, 0.3)) * W * k, h = Math.abs(num(g.h, 0.3)) * H * k;
  const cx = (animated(g, 'x', rel, num(g.x, 0.5)) + s.dx) * W, cy = (animated(g, 'y', rel, num(g.y, 0.5)) + s.dy) * H;
  const amt = clamp(num(g.amount, 0.5), 0, 1), r = num(g.radius, 0) * Math.min(w, h) * 0.5, color = g.color || '#ffd23f';
  ctx.save(); ctx.globalAlpha = alpha;
  if (g.kind === 'blur' || g.kind === 'pixelate') {
    const x0 = clamp(Math.floor(cx - w / 2), 0, W), y0 = clamp(Math.floor(cy - h / 2), 0, H), x1 = clamp(Math.ceil(cx + w / 2), 0, W), y1 = clamp(Math.ceil(cy + h / 2), 0, H);
    const rw = x1 - x0, rh = y1 - y0;
    if (rw >= 2 && rh >= 2) {
      const cell = H * (0.008 + amt * 0.05), tw = Math.max(1, Math.round(rw / cell)), th = Math.max(1, Math.round(rh / cell));
      // Halve step by step, so every source pixel counts and nothing shines through.
      let src = ctx.canvas, sx = x0, sy = y0, sw = rw, sh = rh, i = 0;
      while (sw > tw || sh > th) {
        const nw = Math.max(tw, Math.ceil(sw / 2)), nh = Math.max(th, Math.ceil(sh / 2)), q = temp(env, 'px' + i++, nw, nh);
        q.x.drawImage(src, sx, sy, sw, sh, 0, 0, nw, nh); src = q.c; sx = sy = 0; sw = nw; sh = nh;
      }
      if (g.kind === 'blur') for (let n = 0; n < 3; n++) { const nw = Math.min(rw, sw * 2), nh = Math.min(rh, sh * 2), q = temp(env, 'pu' + n, nw, nh); q.x.drawImage(src, 0, 0, sw, sh, 0, 0, nw, nh); src = q.c; sw = nw; sh = nh; }
      if (r > 0) { roundRect(ctx, cx - w / 2, cy - h / 2, w, h, r); ctx.clip(); }
      ctx.imageSmoothingEnabled = g.kind === 'blur'; ctx.drawImage(src, 0, 0, sw, sh, x0, y0, rw, rh);
    }
    ctx.restore(); return;
  }
  if (g.kind === 'spotlight') {
    ctx.fillStyle = `rgba(0,0,0,${0.3 + amt * 0.6})`; ctx.beginPath(); ctx.rect(0, 0, W, H);
    ctx.ellipse(cx, cy, w / 2, h / 2, (num(g.rotation, 0) * Math.PI) / 180, 0, Math.PI * 2); ctx.fill('evenodd'); ctx.restore(); return;
  }
  ctx.translate(cx, cy); ctx.rotate(((animated(g, 'rotation', rel, num(g.rotation, 0)) + s.rot) * Math.PI) / 180);
  if (s.wipe < 1) { ctx.beginPath(); ctx.rect(-w / 2 - H * 0.05, -h / 2 - H * 0.05, (w + H * 0.1) * s.wipe, h + H * 0.1); ctx.clip(); }
  ctx.fillStyle = ctx.strokeStyle = color; const lw = (ctx.lineWidth = Math.max(1, num(g.strokeWidth, 0.008) * H)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const fin = () => (g.fill === false ? ctx.stroke() : ctx.fill());
  switch (g.kind) {
    case 'ellipse': ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); fin(); break;
    case 'line': ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.stroke(); break;
    case 'arrow': { const a = Math.min(w * 0.4, lw * 4); ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.moveTo(w / 2 - a, -a * 0.8); ctx.lineTo(w / 2, 0); ctx.lineTo(w / 2 - a, a * 0.8); ctx.stroke(); break; }
    case 'star': ctx.beginPath(); for (let i = 0; i < 10; i++) { const q = i % 2 ? 0.42 : 1, an = (i * Math.PI) / 5 - Math.PI / 2; ctx.lineTo((Math.cos(an) * q * w) / 2, (Math.sin(an) * q * h) / 2); } ctx.closePath(); fin(); break;
    case 'progress': { ctx.globalAlpha = alpha * 0.25; ctx.fillStyle = '#ffffff'; roundRect(ctx, -w / 2, -h / 2, w, h, r); ctx.fill(); ctx.globalAlpha = alpha; ctx.fillStyle = color; const q = Math.max(0.001, w * clamp(rel / dur, 0, 1)); roundRect(ctx, -w / 2, -h / 2, q, h, r); ctx.fill(); break; }
    default: roundRect(ctx, -w / 2, -h / 2, w, h, r); fin();
  }
  ctx.restore();
}

export function renderFrame(ctx: Ctx, env: Env, p: ProjectBody, t: number, W: number, H: number, get: GetPicture) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  if (!trackState(p, 'main').hidden) {
    const m = mainAt(p, t);
    if (m.b) {
      const mk = (name: string, c: Clip | null) => { const s = temp(env, name, W, H); s.x.fillStyle = '#000'; s.x.fillRect(0, 0, W, H); if (c) drawClip(s.x, env, c, get(c), t, W, H, true); return s.c; };
      const A = mk('ta', m.a), B = mk('tb', m.b);
      drawTransition(ctx, m.type!, m.p, A, B, W, H);
    } else if (m.a) drawClip(ctx, env, m.a, get(m.a), t, W, H, true);
  }
  for (const c of overlaysAt(p, t)) drawClip(ctx, env, c, get(c), t, W, H, false);
  const byTrack = (a: any, b: any) => num(a.track, 0) - num(b.track, 0);
  if (arr(p.graphics).length) for (const g of activeAt(p.graphics, t).filter((g) => !trackState(p, 'g' + num(g.track, 0)).hidden).sort(byTrack)) drawGraphic(ctx, env, g, t, W, H);
  for (const c of activeAt(p.titles, t).filter((c) => !trackState(p, 't' + num(c.track, 0)).hidden).sort(byTrack)) drawTitle(ctx, c, t, W, H);
  if (arr(p.captions).length && !trackState(p, 'captions').hidden) for (const c of activeAt(p.captions, t)) drawCaption(ctx, c, p.captionStyle, t, W, H);
}
