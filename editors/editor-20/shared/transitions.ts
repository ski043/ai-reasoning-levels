/** Transitions between two finished full-frame pictures. */
import type { Ctx } from './text.ts';
import type { RenderEnv, Surface } from './render.ts';
import { clamp, easeValue } from './timeline.ts';

export const TRANSITIONS = [
  { id: 'crossfade', label: 'Cross dissolve' },
  { id: 'dipBlack', label: 'Dip to black' },
  { id: 'dipWhite', label: 'Dip to white' },
  { id: 'flash', label: 'Flash' },
  { id: 'blur', label: 'Blur' },
  { id: 'zoomIn', label: 'Zoom in' },
  { id: 'zoomOut', label: 'Zoom out' },
  { id: 'whip', label: 'Whip pan' },
  { id: 'slideLeft', label: 'Slide left' },
  { id: 'slideUp', label: 'Slide up' },
  { id: 'pushLeft', label: 'Push left' },
  { id: 'pushRight', label: 'Push right' },
  { id: 'pushUp', label: 'Push up' },
  { id: 'wipeLeft', label: 'Wipe left' },
  { id: 'wipeRight', label: 'Wipe right' },
  { id: 'wipeDown', label: 'Wipe down' },
  { id: 'circle', label: 'Circle reveal' },
  { id: 'clock', label: 'Clock wipe' },
  { id: 'blinds', label: 'Blinds' },
  { id: 'spin', label: 'Spin' },
  { id: 'glitch', label: 'Glitch' },
];

/** Horizontal or all-round blur by shrinking and enlarging. */
function softened(env: RenderEnv, name: string, src: Surface, W: number, H: number, fx: number, fy: number): any {
  if (fx <= 1.05 && fy <= 1.05) return src.canvas;
  const w = Math.max(2, Math.round(W / fx));
  const h = Math.max(2, Math.round(H / fy));
  const small = env.surface(name, w, h);
  small.ctx.drawImage(src.canvas, 0, 0, w, h);
  return small.canvas;
}

export function drawTransition(ctx: Ctx, type: string, p: number, A: Surface, B: Surface, W: number, H: number, env: RenderEnv): void {
  const e = easeValue(p, 'inOut');
  const a = A.canvas;
  const b = B.canvas;
  const full = (img: any, x = 0, y = 0, alpha = 1, scale = 1, rot = 0) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + W / 2, y + H / 2);
    if (rot) ctx.rotate(rot);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.drawImage(img, -W / 2, -H / 2, W, H);
    ctx.restore();
  };
  const clipped = (path: () => void) => {
    full(a);
    ctx.save();
    ctx.beginPath();
    path();
    ctx.clip();
    full(b);
    ctx.restore();
  };
  const tint = (color: string, alpha: number) => {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };

  switch (type) {
    case 'dipBlack':
    case 'dipWhite': {
      full(p < 0.5 ? a : b);
      tint(type === 'dipBlack' ? '#000' : '#fff', p < 0.5 ? p * 2 : (1 - p) * 2);
      break;
    }
    case 'flash':
      full(p < 0.5 ? a : b);
      tint('#fff', Math.max(0, 1 - Math.abs(p - 0.5) * 2.6) ** 2);
      break;
    case 'blur': {
      const f = 1 + Math.sin(Math.PI * p) * 28;
      full(softened(env, 'softA', A, W, H, f, f));
      full(softened(env, 'softB', B, W, H, f, f), 0, 0, e);
      break;
    }
    case 'zoomIn':
      full(b, 0, 0, 1, 0.85 + 0.15 * e);
      full(a, 0, 0, 1 - e, 1 + e * 1.2);
      break;
    case 'zoomOut':
      full(a);
      full(b, 0, 0, e, 1.8 - 0.8 * e);
      break;
    case 'whip': {
      const f = 1 + Math.sin(Math.PI * p) * 34;
      const sa = softened(env, 'softA', A, W, H, f, 1);
      const sb = softened(env, 'softB', B, W, H, f, 1);
      full(sa, -W * e);
      full(sb, W * (1 - e));
      break;
    }
    case 'slideLeft': full(a); full(b, W * (1 - e)); break;
    case 'slideUp': full(a); full(b, 0, H * (1 - e)); break;
    case 'pushLeft': full(a, -W * e); full(b, W * (1 - e)); break;
    case 'pushRight': full(a, W * e); full(b, -W * (1 - e)); break;
    case 'pushUp': full(a, 0, -H * e); full(b, 0, H * (1 - e)); break;
    case 'wipeLeft': clipped(() => ctx.rect(W * (1 - e), 0, W * e, H)); break;
    case 'wipeRight': clipped(() => ctx.rect(0, 0, W * e, H)); break;
    case 'wipeDown': clipped(() => ctx.rect(0, 0, W, H * e)); break;
    case 'circle': clipped(() => ctx.arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * e, 0, Math.PI * 2)); break;
    case 'clock':
      clipped(() => {
        ctx.moveTo(W / 2, H / 2);
        ctx.arc(W / 2, H / 2, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * e);
        ctx.closePath();
      });
      break;
    case 'blinds':
      clipped(() => {
        const n = 12;
        for (let i = 0; i < n; i++) ctx.rect((i * W) / n, 0, (W / n) * e, H);
      });
      break;
    case 'spin':
      tint('#000', 1);
      if (p < 0.5) full(a, 0, 0, 1 - p * 1.2, 1 - p * 1.4, p * 3);
      else full(b, 0, 0, Math.min(1, p * 1.6 - 0.4), 0.3 + (p - 0.5) * 1.4, (p - 1) * 3);
      break;
    case 'glitch': {
      const src = p < 0.5 ? a : b;
      const other = p < 0.5 ? b : a;
      const strength = Math.sin(Math.PI * p);
      const step = Math.floor(p * 14);
      const rand = (i: number) => {
        const v = Math.sin(i * 127.1 + step * 311.7) * 43758.5453;
        return v - Math.floor(v);
      };
      full(src);
      const n = 14;
      for (let i = 0; i < n; i++) {
        if (rand(i) > strength) continue;
        const y = Math.floor((i * H) / n);
        const h = Math.ceil(H / n);
        const dx = Math.round((rand(i + 40) - 0.5) * W * 0.25 * strength);
        ctx.drawImage(rand(i + 80) > 0.6 ? other : src, 0, y, W, h, dx, y, W, h);
      }
      break;
    }
    default: // crossfade
      full(a);
      full(b, 0, 0, p);
  }
}
