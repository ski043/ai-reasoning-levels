// The picture. One frame in, one frame out, on any Canvas 2D context: the
// browser's in the preview, Skia's in the export.
import type { Caption, Clip, Placed, Project, Shape, Title } from './types.ts';
import { activeMedia, clamp, easeBack, easeInOut, easeOut, fadeAt, lerp, num, propAt, type Compiled, type Entry, type Junction } from './timing.ts';
import { drawText, layoutText, rgba, type TextFx } from './text.ts';

export interface Picture { img: any; w: number; h: number }
export interface Env {
  create(w: number, h: number): any;
  frame(e: Entry, frame: number): Picture | null;
  slots?: Map<string, any>;
  noise?: any;
}

export const TRANSITIONS: Record<string, string> = {
  crossfade: 'Cross dissolve', dipblack: 'Dip to black', dipwhite: 'Dip to white', flash: 'Flash',
  wipeleft: 'Wipe left', wiperight: 'Wipe right', wipeup: 'Wipe up', wipedown: 'Wipe down',
  pushleft: 'Push left', pushright: 'Push right', pushup: 'Push up', slide: 'Slide over',
  whip: 'Whip pan', zoom: 'Zoom through', iris: 'Iris', blur: 'Blur', spin: 'Spin', blinds: 'Blinds', pixelate: 'Pixel melt',
};
export const ANIMS: Record<string, string> = {
  none: 'None', fade: 'Fade', slideup: 'Slide up', slidedown: 'Slide down', slideleft: 'Slide left', slideright: 'Slide right',
  zoom: 'Zoom', pop: 'Pop', spin: 'Spin', blur: 'Blur', wipe: 'Reveal', bounce: 'Drop',
};
export const TEXT_ANIMS: Record<string, string> = { ...ANIMS, typewriter: 'Typewriter', words: 'Word by word' };
export const MOTIONS: Record<string, string> = {
  none: 'None', zoomin: 'Slow zoom in', zoomout: 'Slow zoom out', panleft: 'Drift left', panright: 'Drift right',
  panup: 'Drift up', pandown: 'Drift down', shake: 'Handheld', pulse: 'Pulse', float: 'Float',
};
export const BLENDS = ['normal', 'screen', 'multiply', 'overlay', 'soft-light', 'lighten', 'darken', 'color-dodge', 'lighter', 'difference'];

/** A reusable, cleared scratch canvas. */
function scratch(env: Env, slot: string, w: number, h: number) {
  env.slots ??= new Map();
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let c = env.slots.get(slot);
  if (!c || c.width !== w || c.height !== h) { c = env.create(w, h); env.slots.set(slot, c); }
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.clearRect(0, 0, w, h);
  return { c, x };
}

/** Makes a picture much smaller by halving it, so that every canvas averages the same way. */
function shrunk(env: Env, slot: string, draw: (x: any, w: number, h: number) => void, sw: number, sh: number, w: number, h: number) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let n = Math.max(0, Math.ceil(Math.log2(Math.max(sw / w, sh / h, 1))) - 1);
  while (n > 0 && Math.max(w, h) * 2 ** n > 4096) n--;
  let s = scratch(env, slot + n, w * 2 ** n, h * 2 ** n); draw(s.x, s.c.width, s.c.height);
  while (n-- > 0) { const o = scratch(env, slot + n, w * 2 ** n, h * 2 ** n); o.x.imageSmoothingQuality = 'low'; o.x.drawImage(s.c, 0, 0, o.c.width, o.c.height); s = o; }
  return s.c;
}

/** Blurs `src` over the whole of a w×h area; works small so that big blurs stay fast. */
function blurred(env: Env, slot: string, src: any, sw: number, sh: number, w: number, h: number, r: number) {
  const k = Math.max(1, r / 5), a = Math.max(2, Math.round(w / k)), b = Math.max(2, Math.round(h / k)), q = r / k;
  const m = Math.ceil(q * 2.5);
  const s = scratch(env, slot + 's', a + m * 2, b + m * 2);
  // repeat the edge outwards so that borders do not darken
  const small = shrunk(env, slot + 'h', (x, ww, hh) => x.drawImage(src, 0, 0, sw, sh, 0, 0, ww, hh), sw, sh, a, b);
  s.x.drawImage(small, 0, 0, a + m * 2, b + m * 2);
  s.x.drawImage(small, m, m, a, b);
  const o = scratch(env, slot, a, b);
  o.x.filter = `blur(${q}px)`;
  o.x.drawImage(s.c, -m, -m);
  o.x.filter = 'none';
  return o.c;
}

interface Pose { dx: number; dy: number; scale: number; rot: number; alpha: number; blur: number; reveal: number; type?: number; words?: number }
const still = (): Pose => ({ dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1, blur: 0, reveal: 1 });

function animate(p: Pose, it: Placed, t: number, len: number) {
  const run = (type: string, q: number, out: boolean) => { // q: 0 hidden, 1 in place
    const e = easeOut(q), s = out ? -1 : 1;
    if (type === 'typewriter') { p.type = q; return; }
    if (type === 'words') { p.words = q; return; }
    if (type === 'wipe') { p.reveal = Math.min(p.reveal, easeInOut(q)); return; }
    if (type === 'pop') { p.scale *= Math.max(0, easeBack(q)); p.alpha *= Math.min(1, q * 3); return; }
    if (type === 'bounce') { p.dy -= (1 - easeBack(q)) * 0.35; p.alpha *= Math.min(1, q * 3); return; }
    p.alpha *= type === 'fade' ? q : Math.min(1, q * 1.7);
    if (type === 'slideup') p.dy += (1 - e) * 0.16 * s;
    if (type === 'slidedown') p.dy -= (1 - e) * 0.16 * s;
    if (type === 'slideleft') p.dx += (1 - e) * 0.16 * s;
    if (type === 'slideright') p.dx -= (1 - e) * 0.16 * s;
    if (type === 'zoom') p.scale *= 0.5 + 0.5 * e;
    if (type === 'spin') { p.rot -= (1 - e) * 120 * s; p.scale *= 0.4 + 0.6 * e; }
    if (type === 'blur') p.blur += (1 - e) * 0.035;
  };
  const i = it.animIn, o = it.animOut;
  if (i?.type && i.type !== 'none') { const d = Math.min(num(i.duration, 0.5, 0.01), len); if (t < d) run(i.type, clamp(t / d, 0, 1), false); }
  if (o?.type && o.type !== 'none') { const d = Math.min(num(o.duration, 0.5, 0.01), len); if (t > len - d) run(o.type, clamp((len - t) / d, 0, 1), true); }
}

function move(p: Pose, type: string | undefined, amount: number, t: number, len: number) {
  if (!type || type === 'none') return;
  const q = clamp(t / Math.max(0.01, len), 0, 1), a = 0.16 * amount;
  switch (type) {
    case 'zoomin': p.scale *= 1 + a * q; break;
    case 'zoomout': p.scale *= 1 + a * (1 - q); break;
    case 'panleft': p.scale *= 1 + a; p.dx += a * 0.5 * (1 - 2 * q); break;
    case 'panright': p.scale *= 1 + a; p.dx -= a * 0.5 * (1 - 2 * q); break;
    case 'panup': p.scale *= 1 + a; p.dy += a * 0.5 * (1 - 2 * q); break;
    case 'pandown': p.scale *= 1 + a; p.dy -= a * 0.5 * (1 - 2 * q); break;
    case 'shake':
      p.scale *= 1 + 0.06 * amount;
      p.dx += (Math.sin(t * 7.1) + Math.sin(t * 13.7 + 1)) * 0.006 * amount;
      p.dy += (Math.sin(t * 8.3 + 2) + Math.sin(t * 11.9)) * 0.007 * amount;
      p.rot += Math.sin(t * 5.3) * 0.5 * amount; break;
    case 'pulse': p.scale *= 1 + 0.05 * amount * Math.pow(Math.abs(Math.sin(t * Math.PI)), 6); break;
    case 'float': p.dy += Math.sin(t * 1.8) * 0.012 * amount; p.rot += Math.sin(t * 1.3) * 1.2 * amount; break;
  }
}

export interface Box { cx: number; cy: number; w: number; h: number; rot: number; full: { w: number; h: number }; pose: Pose; alpha: number }

const cropOf = (c: Clip) => {
  const l = num(c.crop?.l, 0, 0, 0.95), t = num(c.crop?.t, 0, 0, 0.95);
  return { l, t, r: num(c.crop?.r, 0, 0, 0.98 - l), b: num(c.crop?.b, 0, 0, 0.98 - t) };
};

/** Where a clip sits in a W×H picture. */
export function clipBox(e: Entry, frame: number, fps: number, W: number, H: number): Box {
  const c = e.item as Clip, t = (frame - e.s0) / fps, len = (e.s1 - e.s0) / fps;
  const p = still();
  animate(p, c, t, len); move(p, c.motion, num(c.motionAmount, 1, 0, 4), t, len);
  const mw = e.media?.width || 16, mh = e.media?.height || 9, k = cropOf(c);
  const cw = mw * (1 - k.l - k.r), ch = mh * (1 - k.t - k.b);
  let sx = Math.min(W / cw, H / ch), sy = sx;
  if (c.fit === 'cover') sx = sy = Math.max(W / cw, H / ch);
  if (c.fit === 'fill') { sx = W / cw; sy = H / ch; }
  const s = propAt(c, 'scale', t) * p.scale;
  let w = cw * sx * s, h = ch * sy * s;
  let cx = (propAt(c, 'x', t) + p.dx) * W, cy = (propAt(c, 'y', t) + p.dy) * H;
  const rot = propAt(c, 'rotation', t) + p.rot;
  if (!rot && !c.motion && !c.keys?.scale && !c.keys?.x && !c.keys?.y && p.scale === 1 && !p.dx && !p.dy) {
    const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2), x1 = Math.round(cx + w / 2), y1 = Math.round(cy + h / 2);
    w = Math.max(1, x1 - x0); h = Math.max(1, y1 - y0); cx = x0 + w / 2; cy = y0 + h / 2;
  }
  const alpha = clamp(propAt(c, 'opacity', t), 0, 1) * p.alpha * fadeAt(t, len, num(c.fadeIn, 0, 0), num(c.fadeOut, 0, 0));
  return { cx, cy, w, h, rot, full: { w: w / (1 - k.l - k.r), h: h / (1 - k.t - k.b) }, pose: p, alpha };
}

/** The size a clip is decoded at for the export: as large as it ever gets on screen. */
export function decodeSize(e: Entry, W: number, H: number): { w: number; h: number } {
  const c = e.item as Clip, still = { ...e, item: { ...c, keys: undefined, motion: undefined, animIn: undefined, animOut: undefined, scale: 1 } } as Entry;
  const b = clipBox(still, e.s0, 30, W, H);
  let s = num(c.scale, 1, 0.01, 50);
  if (c.keys?.scale?.length) s = Math.max(...c.keys.scale.map((k) => num(k.v, 1, 0.01, 50)));
  const mw = e.media?.width || 16, mh = e.media?.height || 9;
  const cap = Math.max(1, mw / b.full.w, mh / b.full.h);
  s = Math.min(s, cap);
  return { w: Math.max(2, Math.round(b.full.w * s)), h: Math.max(2, Math.round(b.full.h * s)) };
}

const busy = (c: Clip) => { const f = c.fx; return !!f && Object.values(f).some((v) => typeof v === 'number' && v > 0); };

/** When a frame is nothing but one untouched clip that fills the picture, returns it. */
export function plainEntry(c: Compiled, frame: number, W: number, H: number): Entry | null {
  let one: Entry | null = null;
  for (const e of c.main) if (frame >= e.f0 && frame < e.f1) { if (one) return null; one = e; }
  if (!one?.media || one.media.type !== 'video') return null;
  for (const e of c.upper) if (frame >= e.f0 && frame < e.f1) return null;
  for (const e of c.captions) if (frame >= e.f0 && frame < e.f1) return null;
  const i = one.item as Clip;
  if (busy(i) || i.flipH || i.flipV || i.chroma || (i.mask && i.mask !== 'none') || i.radius || i.borderWidth || i.motion || i.keys || i.blend || i.crop) return null;
  const b = clipBox(one, frame, c.fps, W, H), d = decodeSize(one, W, H);
  return b.alpha === 1 && !b.rot && b.pose.blur === 0 && b.pose.reveal === 1 && b.w === W && b.h === H && b.cx === W / 2 && b.cy === H / 2 && d.w === W && d.h === H ? one : null;
}

function maskPath(x: any, type: string, w: number, h: number, r: number) {
  x.beginPath();
  if (type === 'circle') { const q = Math.min(w, h) / 2; x.arc(0, 0, q, 0, Math.PI * 2); }
  else if (type === 'diamond') { x.moveTo(0, -h / 2); x.lineTo(w / 2, 0); x.lineTo(0, h / 2); x.lineTo(-w / 2, 0); x.closePath(); }
  else if (type === 'star') star(x, w, h);
  else if (type === 'heart') {
    const s = Math.min(w, h) / 2;
    x.moveTo(0, s * 0.95); x.bezierCurveTo(-s * 1.5, -s * 0.1, -s * 0.75, -s * 1.15, 0, -s * 0.45);
    x.bezierCurveTo(s * 0.75, -s * 1.15, s * 1.5, -s * 0.1, 0, s * 0.95); x.closePath();
  } else x.roundRect(-w / 2, -h / 2, w, h, Math.max(0, r));
}
function star(x: any, w: number, h: number) {
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? 0.42 : 1;
    x[i ? 'lineTo' : 'moveTo']((Math.cos(a) * w * q) / 2, (Math.sin(a) * h * q) / 2);
  }
  x.closePath();
}

function noise(env: Env) {
  if (env.noise) return env.noise;
  const c = env.create(256, 256), x = c.getContext('2d'), d = x.createImageData(256, 256);
  let s = 1234567;
  for (let i = 0; i < d.data.length; i += 4) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = (s >> 16) & 255; d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return (env.noise = c);
}

/** Applies a clip's effects and returns a picture of just its visible part. */
function treat(env: Env, slot: string, pic: Picture, c: Clip, w: number, h: number, H: number, frame: number): Picture {
  const f = c.fx!, k = cropOf(c), v = (n: keyof typeof f) => num(f[n], 0, 0, 1);
  const lim = Math.min(1, 4096 / Math.max(w, h)); w = Math.max(2, Math.round(w * lim)); h = Math.max(2, Math.round(h * lim));
  const cut = (x: any, X: number, Y: number, ww: number, hh: number) =>
    x.drawImage(pic.img, k.l * pic.w, k.t * pic.h, (1 - k.l - k.r) * pic.w, (1 - k.t - k.b) * pic.h, X, Y, ww, hh);
  let a = scratch(env, slot + 'a', w, h);
  if (v('pixelate') > 0) {
    const cell = Math.max(2, v('pixelate') * 0.09 * H), pw = Math.max(1, Math.round(w / cell)), ph = Math.max(1, Math.round(h / cell));
    const s = shrunk(env, slot + 'p', (x, ww, hh) => cut(x, 0, 0, ww, hh), pic.w, pic.h, pw, ph);
    a.x.imageSmoothingEnabled = false; a.x.drawImage(s, 0, 0, w, h); a.x.imageSmoothingEnabled = true;
  } else cut(a.x, 0, 0, w, h);
  if (v('mirror') > 0) { a.x.save(); a.x.translate(w, 0); a.x.scale(-1, 1); a.x.drawImage(a.c, 0, 0, w / 2, h, 0, 0, w / 2, h); a.x.restore(); }
  if (v('blur') > 0) {
    const b = blurred(env, slot + 'b', a.c, w, h, w, h, v('blur') * 0.06 * H);
    a.x.clearRect(0, 0, w, h); a.x.drawImage(b, 0, 0, w, h);
  }
  if (v('rgbSplit') > 0) {
    const off = v('rgbSplit') * 0.025 * H, o = scratch(env, slot + 'o', w, h);
    o.x.globalCompositeOperation = 'lighter';
    [['#ff0000', -off], ['#00ff00', 0], ['#0000ff', off]].forEach(([col, dx]) => {
      const s = scratch(env, slot + 'c', w, h);
      s.x.drawImage(a.c, 0, 0); s.x.drawImage(a.c, dx as number, 0);
      s.x.globalCompositeOperation = 'multiply'; s.x.fillStyle = col; s.x.fillRect(0, 0, w, h);
      o.x.drawImage(s.c, 0, 0);
    });
    a = scratch(env, slot + 'a', w, h); a.x.drawImage(o.c, 0, 0);
  }
  const over = (fn: (x: any) => void) => { a.x.save(); fn(a.x); a.x.restore(); };
  if (v('glow') > 0) {
    const b = blurred(env, slot + 'b', a.c, w, h, w, h, 0.03 * H);
    over((x) => { x.globalCompositeOperation = 'screen'; x.globalAlpha = v('glow') * 0.8; x.drawImage(b, 0, 0, w, h); });
  }
  const paint = c.chroma ? 'source-atop' : 'source-over';
  if (v('scanlines') > 0) over((x) => {
    x.globalCompositeOperation = paint; x.fillStyle = `rgba(0,0,0,${v('scanlines') * 0.6})`;
    const s = (4 * H) / 1080; for (let y = 0; y < h; y += s) x.fillRect(0, y, w, s / 2);
  });
  if (v('vignette') > 0) over((x) => {
    x.globalCompositeOperation = paint; const r = Math.hypot(w, h) / 2;
    x.translate(w / 2, h / 2);
    const g = x.createRadialGradient(0, 0, r * 0.35, 0, 0, r);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.6, `rgba(0,0,0,${v('vignette') * 0.35})`); g.addColorStop(1, `rgba(0,0,0,${v('vignette') * 0.95})`);
    x.fillStyle = g; x.fillRect(-w / 2, -h / 2, w, h);
  });
  if (v('grain') > 0) over((x) => {
    const n = noise(env), s = (256 * H) / 1080 * 1.5; let q = (Math.imul(frame + 7, 2654435761) >>> 8) & 0xffff;
    const ox = -(q % 256) / 256 * s, oy = -((q >> 8) % 256) / 256 * s;
    x.globalCompositeOperation = 'overlay'; x.globalAlpha = v('grain') * 0.55;
    for (let y = oy; y < h; y += s) for (let X = ox; X < w; X += s) x.drawImage(n, X, y, s + 1, s + 1);
  });
  return { img: a.c, w, h };
}

function drawClip(ctx: any, env: Env, slot: string, e: Entry, frame: number, fps: number, W: number, H: number) {
  const c = e.item as Clip, pic = env.frame(e, frame);
  const b = clipBox(e, frame, fps, W, H);
  if (b.alpha <= 0) return;
  if (e.kind === 'clip') {
    if (c.background === 'color') { ctx.save(); ctx.globalAlpha = b.alpha; ctx.fillStyle = rgba(c.backgroundColor, 1); ctx.fillRect(0, 0, W, H); ctx.restore(); }
    else if (c.background === 'blur' && pic) {
      const s = Math.max(W / pic.w, H / pic.h) * 1.1, sw = W / s, sh = H / s;
      const q = scratch(env, slot + 'g', W / 4, H / 4);
      q.x.drawImage(pic.img, (pic.w - sw) / 2, (pic.h - sh) / 2, sw, sh, 0, 0, q.c.width, q.c.height);
      const bg = blurred(env, slot + 'h', q.c, q.c.width, q.c.height, q.c.width, q.c.height, H * 0.012);
      ctx.save(); ctx.globalAlpha = b.alpha; ctx.drawImage(bg, 0, 0, W, H);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
  }
  if (!pic) return;
  const k = cropOf(c);
  let src = pic, sx = k.l * pic.w, sy = k.t * pic.h, sw = (1 - k.l - k.r) * pic.w, sh = (1 - k.t - k.b) * pic.h;
  if (busy(c)) { src = treat(env, slot, pic, c, b.w, b.h, H, frame); sx = sy = 0; sw = src.w; sh = src.h; }
  ctx.save();
  ctx.globalAlpha = b.alpha;
  if (c.blend && c.blend !== 'normal' && BLENDS.includes(c.blend)) ctx.globalCompositeOperation = c.blend;
  ctx.translate(b.cx, b.cy);
  if (b.rot) ctx.rotate((b.rot * Math.PI) / 180);
  if (b.pose.reveal < 1) { ctx.beginPath(); ctx.rect(-b.w / 2, -b.h / 2, b.w * b.pose.reveal, b.h); ctx.clip(); }
  const mask = c.mask && c.mask !== 'none' ? c.mask : '', r = num(c.radius, 0, 0, 1) * Math.min(b.w, b.h) / 2;
  if (num(c.shadow, 0) > 0 && !c.chroma) {
    ctx.save(); ctx.shadowColor = `rgba(0,0,0,${0.75 * num(c.shadow, 0, 0, 1)})`; ctx.shadowBlur = H * 0.04; ctx.shadowOffsetY = H * 0.012;
    ctx.fillStyle = '#000'; maskPath(ctx, mask, b.w - 2, b.h - 2, r); ctx.fill(); ctx.restore();
  }
  ctx.save();
  if (mask || r > 0) { maskPath(ctx, mask, b.w, b.h, r); ctx.clip(); }
  if (c.flipH || c.flipV) ctx.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (b.pose.blur > 0) {
    const s = scratch(env, slot + 'q', b.w, b.h);
    s.x.drawImage(src.img, sx, sy, sw, sh, 0, 0, s.c.width, s.c.height);
    ctx.drawImage(blurred(env, slot + 'r', s.c, s.c.width, s.c.height, s.c.width, s.c.height, b.pose.blur * H), -b.w / 2, -b.h / 2, b.w, b.h);
  } else ctx.drawImage(src.img, sx, sy, sw, sh, -b.w / 2, -b.h / 2, b.w, b.h);
  ctx.restore();
  if (num(c.borderWidth, 0) > 0) {
    const bw = num(c.borderWidth, 0, 0, 0.2) * H; ctx.lineWidth = bw; ctx.strokeStyle = rgba(c.borderColor, 1, '#ffffff');
    maskPath(ctx, mask, b.w, b.h, r); ctx.stroke();
  }
  ctx.restore();
}

function transition(ctx: any, env: Env, j: Junction, frame: number, fps: number, W: number, H: number, from: Entry, to: Entry, bg: string) {
  const side = (slot: string, e: Entry) => { const s = scratch(env, slot, W, H); s.x.fillStyle = bg; s.x.fillRect(0, 0, W, H); drawClip(s.x, env, slot, e, frame, fps, W, H); return s.c; };
  const A = side('A', from), B = side('B', to);
  const p = clamp((frame - j.f0 + 0.5) / (j.f1 - j.f0), 0, 1), e = easeInOut(p);
  const put = (i: any, x = 0, y = 0, a = 1) => { ctx.globalAlpha = a; ctx.drawImage(i, x, y); ctx.globalAlpha = 1; };
  const clip = (fn: () => void) => { ctx.save(); ctx.beginPath(); fn(); ctx.clip(); put(B); ctx.restore(); };
  const around = (i: any, s: number, rot: number, a: number) => { ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(rot); ctx.scale(s, s); ctx.globalAlpha = a; ctx.drawImage(i, -W / 2, -H / 2); ctx.restore(); };
  ctx.save();
  switch (j.type) {
    case 'dipblack': case 'dipwhite': case 'flash': {
      const m = j.type === 'flash' ? 0.25 : 0.5;
      put(p < m ? A : B); ctx.globalAlpha = p < m ? p / m : 1 - (p - m) / (1 - m);
      ctx.fillStyle = j.type === 'dipblack' ? '#000' : '#fff'; ctx.fillRect(0, 0, W, H); break;
    }
    case 'wipeleft': put(A); clip(() => ctx.rect(W * (1 - e), 0, W * e + 1, H)); break;
    case 'wiperight': put(A); clip(() => ctx.rect(0, 0, W * e, H)); break;
    case 'wipeup': put(A); clip(() => ctx.rect(0, H * (1 - e), W, H * e + 1)); break;
    case 'wipedown': put(A); clip(() => ctx.rect(0, 0, W, H * e)); break;
    case 'pushleft': put(A, -W * e); put(B, W - W * e); break;
    case 'pushright': put(A, W * e); put(B, W * e - W); break;
    case 'pushup': put(A, 0, -H * e); put(B, 0, H - H * e); break;
    case 'slide': put(A); ctx.fillStyle = `rgba(0,0,0,${0.5 * e})`; ctx.fillRect(0, 0, W, H); put(B, W * (1 - e)); break;
    case 'whip': {
      const s = scratch(env, 'W', W, H), r = Math.sin(p * Math.PI);
      s.x.drawImage(A, -W * e, 0); s.x.drawImage(B, W - W * e, 0);
      const n = 9; for (let i = 0; i < n; i++) { ctx.globalAlpha = 1 / (i + 1); ctx.drawImage(s.c, (i - n / 2) * r * W * 0.022, 0); } break;
    }
    case 'zoom': put(B); around(B, 0.6 + 0.4 * e, 0, 1); around(A, 1 + e * 1.6, 0, 1 - clamp((p - 0.25) / 0.5, 0, 1)); break;
    case 'iris': put(A); clip(() => ctx.arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * e, 0, Math.PI * 2)); break;
    case 'blinds': put(A); clip(() => { for (let i = 0; i < 10; i++) ctx.rect((i * W) / 10, 0, (W / 10) * e + 0.5, H); }); break;
    case 'spin': ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); if (p < 0.5) around(A, 1 + p * 1.5, p * p * 5, 1); else around(B, 1 + (1 - p) * 1.5, -(1 - p) * (1 - p) * 5, 1); break;
    case 'blur': {
      const r = Math.sin(p * Math.PI) * 0.05 * H;
      const m = scratch(env, 'W', W, H); m.x.drawImage(A, 0, 0); m.x.globalAlpha = p; m.x.drawImage(B, 0, 0);
      ctx.drawImage(r > 0.7 ? blurred(env, 'X', m.c, W, H, W, H, r) : m.c, 0, 0, W, H); break;
    }
    case 'pixelate': {
      const cell = Math.max(1, Math.sin(p * Math.PI) * 0.09 * H), s = shrunk(env, 'P', (x, w, h) => x.drawImage(p < 0.5 ? A : B, 0, 0, w, h), W, H, Math.max(2, W / cell), Math.max(2, H / cell));
      ctx.imageSmoothingEnabled = false; ctx.drawImage(s, 0, 0, W, H); break;
    }
    default: put(A); put(B, 0, 0, p);
  }
  ctx.restore();
}

export const titleSize = (t: Title, H: number) => Math.max(1, num(t.size, 0.1, 0.002, 4) * H);
function tokens(text: string, t: number, len: number) {
  if (!text.includes('{')) return text;
  const f = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  return text.replaceAll('{timer}', f(Math.max(0, t))).replaceAll('{countdown}', f(Math.max(0, Math.ceil(len - t - 1e-6)))).replaceAll('{percent}', `${Math.round(clamp(t / len, 0, 1) * 100)}%`);
}
export function titleBox(ctx: any, t: Title, W: number, H: number) {
  ctx.save(); const px = titleSize(t, H), L = layoutText(ctx, t, String(t.text), px, num(t.width, 0, 0, 2) * W); ctx.restore();
  const pad = t.bg ? num(t.bgPad, 0.3, 0, 3) * px : px * 0.12;
  return { w: L.w + pad * 2, h: L.h + pad * 1.6 };
}

function pose(it: Placed & { fadeIn?: number; fadeOut?: number; motion?: string }, e: Entry, frame: number, fps: number, W: number, H: number) {
  const t = (frame - e.s0) / fps, len = (e.s1 - e.s0) / fps, p = still();
  animate(p, it, t, len); move(p, it.motion, 1, t, len);
  return {
    p, t, len, x: (propAt(it, 'x', t) + p.dx) * W, y: (propAt(it, 'y', t) + p.dy) * H, scale: propAt(it, 'scale', t) * p.scale,
    rot: propAt(it, 'rotation', t) + p.rot, alpha: clamp(propAt(it, 'opacity', t), 0, 1) * p.alpha * fadeAt(t, len, num(it.fadeIn, 0, 0), num(it.fadeOut, 0, 0)),
  };
}

function drawTitle(ctx: any, e: Entry, frame: number, fps: number, W: number, H: number) {
  const s = e.item as Title, q = pose(s, e, frame, fps, W, H);
  if (q.alpha <= 0 || q.scale <= 0 || !s.text) return;
  ctx.save();
  const L = layoutText(ctx, s, tokens(s.text, q.t, q.len), titleSize(s, H), num(s.width, 0, 0, 2) * W);
  ctx.translate(q.x, q.y); if (q.rot) ctx.rotate((q.rot * Math.PI) / 180); if (q.scale !== 1) ctx.scale(q.scale, q.scale);
  ctx.globalAlpha = q.alpha;
  if (q.p.reveal < 1) { const m = L.px; ctx.beginPath(); ctx.rect(-L.w / 2 - m, -L.h / 2 - m, (L.w + 2 * m) * q.p.reveal, L.h + 2 * m); ctx.clip(); }
  if (q.p.blur > 0) ctx.filter = `blur(${q.p.blur * H}px)`;
  const fx: TextFx = {}; if (q.p.type != null) fx.type = q.p.type; if (q.p.words != null) fx.words = q.p.words;
  drawText(ctx, s, L, H, fx);
  ctx.filter = 'none'; ctx.restore();
}

function drawShape(ctx: any, env: Env, e: Entry, frame: number, fps: number, W: number, H: number) {
  const s = e.item as Shape, q = pose(s, e, frame, fps, W, H);
  const w = num(s.w, 0.3, 0, 5) * W * q.scale, h = num(s.h, 0.2, 0, 5) * H * q.scale, amount = num(s.amount, 0.5, 0, 1);
  if (q.alpha <= 0 || (w < 0.5 && h < 0.5)) return;
  if (s.type === 'spotlight') {
    ctx.save(); ctx.fillStyle = `rgba(0,0,0,${amount * q.alpha})`; ctx.beginPath(); ctx.rect(0, 0, W, H);
    ctx.moveTo(q.x + w / 2, q.y); ctx.ellipse(q.x, q.y, w / 2, h / 2, 0, 0, Math.PI * 2, true); ctx.fill('evenodd'); ctx.restore(); return;
  }
  if (s.type === 'blur' || s.type === 'mosaic') {
    const x0 = q.x - w / 2, y0 = q.y - h / 2, cell = Math.max(2, (0.01 + amount * 0.07) * H);
    const src = scratch(env, 'S', w, h); src.x.drawImage(ctx.canvas, -Math.round(x0), -Math.round(y0));
    ctx.save(); ctx.globalAlpha = q.alpha; ctx.beginPath();
    ctx.roundRect(x0, y0, w, h, num(s.radius, 0, 0, 1) * Math.min(w, h) / 2); ctx.clip();
    if (s.type === 'blur') ctx.drawImage(blurred(env, 'T', src.c, src.c.width, src.c.height, w, h, cell), x0, y0, w, h);
    else {
      const m = shrunk(env, 'M', (x, a, b) => x.drawImage(src.c, 0, 0, a, b), src.c.width, src.c.height, w / cell, h / cell);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(m, x0, y0, w, h);
    }
    ctx.restore(); return;
  }
  ctx.save(); ctx.globalAlpha = q.alpha; ctx.translate(q.x, q.y); if (q.rot) ctx.rotate((q.rot * Math.PI) / 180);
  if (q.p.reveal < 1) { ctx.beginPath(); ctx.rect(-w / 2 - H * 0.05, -h / 2 - H * 0.05, (w + H * 0.1) * q.p.reveal, h + H * 0.1); ctx.clip(); }
  if (q.p.blur > 0) ctx.filter = `blur(${q.p.blur * H}px)`;
  const sw = num(s.strokeWidth, 0, 0, 0.5) * H, fo = num(s.fillOpacity, 1, 0, 1);
  const fill = () => { if (s.fill && fo > 0) { ctx.fillStyle = rgba(s.fill, fo); ctx.fill(); } if (s.stroke && sw > 0) { ctx.lineWidth = sw; ctx.strokeStyle = rgba(s.stroke, 1); ctx.lineJoin = 'round'; ctx.stroke(); } };
  ctx.beginPath();
  if (s.type === 'ellipse') { ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); fill(); }
  else if (s.type === 'triangle') { ctx.moveTo(0, -h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath(); fill(); }
  else if (s.type === 'star') { star(ctx, w, h); fill(); }
  else if (s.type === 'line') { ctx.roundRect(-w / 2, -h / 2, w, h, h / 2); fill(); }
  else if (s.type === 'arrow') {
    const head = Math.min(w * 0.5, h), bar = h * 0.17;
    ctx.moveTo(-w / 2, -bar); ctx.lineTo(w / 2 - head, -bar); ctx.lineTo(w / 2 - head, -h / 2); ctx.lineTo(w / 2, 0);
    ctx.lineTo(w / 2 - head, h / 2); ctx.lineTo(w / 2 - head, bar); ctx.lineTo(-w / 2, bar); ctx.closePath(); fill();
  } else {
    const r = num(s.radius, 0, 0, 1) * Math.min(w, h) / 2; ctx.roundRect(-w / 2, -h / 2, w, h, r);
    if (s.type === 'progress') {
      ctx.fillStyle = rgba(s.stroke, 0.35, '#000000'); ctx.fill(); ctx.clip(); ctx.fillStyle = rgba(s.fill, fo, '#ffffff');
      ctx.fillRect(-w / 2, -h / 2, w * clamp((q.t + 1 / fps) / q.len, 0, 1), h);
    } else fill();
  }
  ctx.filter = 'none'; ctx.restore();
}

export const CAPTION_DEFAULT = { font: 'Inter', weight: 700, size: 0.055, x: 0.5, y: 0.86, color: '#ffffff', width: 0.8, strokeColor: '#000000', strokeWidth: 0.08, mode: 'line' as const, highlight: '#ffd23f' };
export function captionTitle(p: Project, c: Caption): Title {
  return { ...CAPTION_DEFAULT, ...p.captionStyle, id: c.id, text: c.text, start: c.start, end: c.end } as Title;
}
function drawCaption(ctx: any, p: Project, e: Entry, frame: number, fps: number, W: number, H: number) {
  const s = captionTitle(p, e.item), st = { ...CAPTION_DEFAULT, ...p.captionStyle };
  if (!s.text) return;
  ctx.save();
  const L = layoutText(ctx, s, s.text, titleSize(s, H), num(s.width, 0.8, 0, 2) * W);
  ctx.translate(num(s.x, 0.5) * W, num(s.y, 0.86) * H);
  const fx: TextFx = {};
  if (st.mode !== 'line') {
    const words = L.lines.flatMap((l) => l.words), total = words.reduce((n, w) => n + w.text.length + 1.5, 0);
    const q = ((frame - e.s0) / Math.max(1, e.s1 - e.s0)) * total; let acc = 0, i = 0;
    for (; i < words.length - 1; i++) { acc += words[i].text.length + 1.5; if (acc > q) break; }
    fx.active = i; fx.mode = st.mode; fx.highlight = st.highlight;
  }
  drawText(ctx, s, L, H, fx);
  ctx.restore();
}

export function composeFrame(ctx: any, W: number, H: number, p: Project, c: Compiled, frame: number, env: Env) {
  const bg = rgba(p.background, 1, '#000000');
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const on = c.main.filter((e) => frame >= e.f0 && frame < e.f1);
  const j = on.find((e) => e.tin && frame >= e.tin.f0 && frame < e.tin.f1);
  if (j) transition(ctx, env, j.tin!, frame, c.fps, W, H, j.tin!.other, j, bg);
  else for (const e of on) drawClip(ctx, env, 'A', e, frame, c.fps, W, H);
  for (const e of c.upper) {
    if (frame < e.f0 || frame >= e.f1) continue;
    if (e.kind === 'overlay') drawClip(ctx, env, 'O', e, frame, c.fps, W, H);
    else if (e.kind === 'title') drawTitle(ctx, e, frame, c.fps, W, H);
    else drawShape(ctx, env, e, frame, c.fps, W, H);
  }
  for (const e of c.captions) if (frame >= e.f0 && frame < e.f1) drawCaption(ctx, p, e, frame, c.fps, W, H);
}
export { activeMedia, lerp };
