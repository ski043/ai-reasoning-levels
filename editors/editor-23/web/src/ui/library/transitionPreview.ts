// Small previews of the transitions, computed with the same formulas the renderer uses
// (see shared/plan.ts).
import { hash3 } from '../../../../shared/plan.ts';
import type { TransitionType } from '../../../../shared/types.ts';

export const TRANSITION_LABELS: Record<TransitionType, string> = {
  dissolve: 'Cross dissolve', fadeBlack: 'Through black', fadeWhite: 'Flash', wipeLeft: 'Wipe left', wipeRight: 'Wipe right',
  wipeUp: 'Wipe up', wipeDown: 'Wipe down', slideLeft: 'Push left', slideRight: 'Push right', slideUp: 'Push up',
  slideDown: 'Push down', zoom: 'Zoom through', circle: 'Circle', blur: 'Blur', spin: 'Spin', whip: 'Whip pan', glitch: 'Glitch',
};

export const PW = 128, PH = 72;

function scene(kind: 'a' | 'b'): ImageData {
  const c = document.createElement('canvas');
  c.width = PW;
  c.height = PH;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const sky = g.createLinearGradient(0, 0, 0, PH);
  if (kind === 'a') {
    sky.addColorStop(0, '#ff8a5c');
    sky.addColorStop(1, '#ffd29d');
    g.fillStyle = sky;
    g.fillRect(0, 0, PW, PH);
    g.fillStyle = '#fff4d6';
    g.beginPath();
    g.arc(94, 24, 11, 0, 7);
    g.fill();
    g.fillStyle = '#7a3b53';
    g.beginPath();
    g.moveTo(0, PH);
    g.lineTo(0, 52);
    g.lineTo(34, 30);
    g.lineTo(62, 56);
    g.lineTo(86, 42);
    g.lineTo(PW, 62);
    g.lineTo(PW, PH);
    g.fill();
  } else {
    sky.addColorStop(0, '#12213f');
    sky.addColorStop(1, '#2a6f7f');
    g.fillStyle = sky;
    g.fillRect(0, 0, PW, PH);
    g.fillStyle = '#0a1322';
    for (const [x, y, w] of [[6, 34, 18], [28, 22, 14], [46, 42, 20], [72, 28, 16], [92, 38, 30]]) g.fillRect(x, y, w, PH - y);
    g.fillStyle = '#ffd76a';
    for (let i = 0; i < 26; i++) g.fillRect(9 + ((i * 37) % 106), 36 + ((i * 17) % 32), 2, 2);
    g.beginPath();
    g.arc(108, 14, 6, 0, 7);
    g.fillStyle = '#e8f1ff';
    g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.font = '600 22px "RS Inter-600", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(kind === 'a' ? 'A' : 'B', PW / 2, PH / 2 - 4);
  return g.getImageData(0, 0, PW, PH);
}

let scenes: [ImageData, ImageData] | null = null;
const getScenes = () => (scenes ??= [scene('a'), scene('b')]);

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const px = [0, 0, 0];
/** bilinear sample at uv into `px` */
function sample(img: ImageData, u: number, v: number, mirror = false) {
  if (mirror) {
    u = Math.abs(u % 2);
    v = Math.abs(v % 2);
    if (u > 1) u = 2 - u;
    if (v > 1) v = 2 - v;
  }
  const x = clamp(u * PW - 0.5, 0, PW - 1), y = clamp(v * PH - 0.5, 0, PH - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(PW - 1, x0 + 1), y1 = Math.min(PH - 1, y0 + 1);
  const fx = x - x0, fy = y - y0, d = img.data;
  for (let c = 0; c < 3; c++) {
    const top = d[(y0 * PW + x0) * 4 + c] * (1 - fx) + d[(y0 * PW + x1) * 4 + c] * fx;
    const bot = d[(y1 * PW + x0) * 4 + c] * (1 - fx) + d[(y1 * PW + x1) * 4 + c] * fx;
    px[c] = top * (1 - fy) + bot * fy;
  }
}

function boxBlur(img: ImageData, radius: number): ImageData {
  const r = Math.round(radius);
  if (r < 1) return img;
  const out = new ImageData(new Uint8ClampedArray(img.data), PW, PH);
  const tmp = new Uint8ClampedArray(img.data);
  const pass = (src: Uint8ClampedArray, dst: Uint8ClampedArray, horizontal: boolean) => {
    for (let y = 0; y < PH; y++) {
      for (let x = 0; x < PW; x++) {
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let k = -r; k <= r; k++) {
            const xx = horizontal ? clamp(x + k, 0, PW - 1) : x;
            const yy = horizontal ? y : clamp(y + k, 0, PH - 1);
            s += src[(yy * PW + xx) * 4 + c];
          }
          dst[(y * PW + x) * 4 + c] = s / (2 * r + 1);
        }
      }
    }
  };
  pass(img.data, tmp, true);
  pass(tmp, out.data, false);
  return out;
}

export function drawTransition(ctx: CanvasRenderingContext2D, type: TransitionType, p: number): void {
  let [A, B] = getScenes();
  const out = ctx.createImageData(PW, PH);
  if (type === 'blur') {
    A = boxBlur(A, p * 0.03 * PH * 1.6);
    B = boxBlur(B, (1 - p) * 0.03 * PH * 1.6);
  }
  const e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
  const half = Math.hypot(PW, PH) / 2;
  const peak = 1 - Math.abs(2 * p - 1);
  const col = [0, 0, 0];
  const take = (img: ImageData, u: number, v: number, weight = 1, mirror = false) => {
    sample(img, u, v, mirror);
    for (let c = 0; c < 3; c++) col[c] += px[c] * weight;
  };
  const rotated = (img: ImageData, u: number, v: number, angle: number, scale: number, weight: number) => {
    const x = (u - 0.5) * PW, y = (v - 0.5) * PH;
    const cos = Math.cos(-angle), sin = Math.sin(-angle);
    take(img, (x * cos - y * sin) / scale / PW + 0.5, (x * sin + y * cos) / scale / PH + 0.5, weight, true);
  };
  const push = (u: number, v: number, amount: number) => (u < 1 - amount ? take(A, u + amount, v) : take(B, u - 1 + amount, v));
  for (let y = 0; y < PH; y++) {
    for (let x = 0; x < PW; x++) {
      const u = (x + 0.5) / PW, v = (y + 0.5) / PH;
      col[0] = col[1] = col[2] = 0;
      switch (type) {
        case 'fadeBlack':
          p < 0.5 ? take(A, u, v, 1 - 2 * p) : take(B, u, v, 2 * p - 1);
          break;
        case 'fadeWhite': {
          const w = p < 0.5 ? 2 * p : 2 - 2 * p;
          take(p < 0.5 ? A : B, u, v, 1 - w);
          for (let c = 0; c < 3; c++) col[c] += 255 * w;
          break;
        }
        case 'wipeLeft': take(u > 1 - p ? B : A, u, v); break;
        case 'wipeRight': take(u < p ? B : A, u, v); break;
        case 'wipeUp': take(v > 1 - p ? B : A, u, v); break;
        case 'wipeDown': take(v < p ? B : A, u, v); break;
        case 'slideLeft': push(u, v, p); break;
        case 'slideRight': u > p ? take(A, u - p, v) : take(B, u + 1 - p, v); break;
        case 'slideUp': v < 1 - p ? take(A, u, v + p) : take(B, u, v - 1 + p); break;
        case 'slideDown': v > p ? take(A, u, v - p) : take(B, u, v + 1 - p); break;
        case 'zoom': {
          const m = smooth(0.2, 0.8, p);
          take(A, (u - 0.5) / (1 + 0.6 * p) + 0.5, (v - 0.5) / (1 + 0.6 * p) + 0.5, 1 - m);
          take(B, (u - 0.5) / (1.6 - 0.6 * p) + 0.5, (v - 0.5) / (1.6 - 0.6 * p) + 0.5, m);
          break;
        }
        case 'circle': {
          const d = Math.hypot(x + 0.5 - PW / 2, y + 0.5 - PH / 2);
          const m = clamp(p * half - d + 0.5, 0, 1);
          take(A, u, v, 1 - m);
          take(B, u, v, m);
          break;
        }
        case 'spin': {
          const m = smooth(0, 1, p);
          rotated(A, u, v, (p * Math.PI) / 2, 1 + p, 1 - m);
          rotated(B, u, v, ((p - 1) * Math.PI) / 2, 2 - p, m);
          break;
        }
        case 'whip': {
          const spread = peak * 0.12;
          for (let k = 0; k < 7; k++) {
            const uu = clamp(u + (k / 6 - 0.5) * spread, 0, 0.9999);
            uu < 1 - e ? take(A, uu + e, v, 1 / 7) : take(B, uu - 1 + e, v, 1 / 7);
          }
          break;
        }
        case 'glitch': {
          const band = Math.floor(v * 24), step = Math.floor(p * 12);
          const img = hash3(band, step, 3) < p ? B : A;
          const uu = clamp(u + (hash3(band, step, 5) - 0.5) * 0.2 * peak, 0, 1);
          sample(img, clamp(uu + 0.02 * peak, 0, 1), v);
          col[0] = px[0];
          sample(img, uu, v);
          col[1] = px[1];
          sample(img, clamp(uu - 0.02 * peak, 0, 1), v);
          col[2] = px[2];
          break;
        }
        default:
          take(A, u, v, 1 - p);
          take(B, u, v, p);
      }
      const i = (y * PW + x) * 4;
      out.data[i] = col[0];
      out.data[i + 1] = col[1];
      out.data[i + 2] = col[2];
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
}
