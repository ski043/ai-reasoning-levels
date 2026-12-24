// Test pictures computed from formulas, so that Chrome and Node start from the same bytes.
export type Kind = 'photo' | 'night' | 'green' | 'logo' | 'portrait' | 'red' | 'blue';

const clamp = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
const step = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** x and y run 0..1, returns r, g, b, a in 0..255. */
function colorAt(kind: Kind, x: number, y: number, aspect: number): number[] {
  if (kind === 'red') return [214, 40, 40, 255];
  if (kind === 'blue') return [30, 80, 200, 255];
  if (kind === 'logo') {
    const d = Math.hypot((x - 0.5) * aspect, y - 0.5), ring = d < 0.46 && d > 0.3, dot = d < 0.17;
    const edge = ring ? 1 : dot ? 1 : 0;
    return [255, dot ? 210 : 120, dot ? 60 : 40, edge * 255];
  }
  const person = () => {
    // Head, neck and shoulders in skin and shirt colours.
    const px = (x - 0.5) * aspect, head = Math.hypot(px / 0.13, (y - 0.4) / 0.18), hair = Math.hypot(px / 0.15, (y - 0.35) / 0.19);
    const shoulders = Math.hypot(px / 0.34, (y - 1.0) / 0.4);
    if (head < 1) return mix([236, 188, 158], [178, 118, 92], step(-0.6, 1.1, (px / 0.13) * 0.8 + (y - 0.4) / 0.36));
    if (hair < 1 && y < 0.5) return [58, 38, 30];
    if (Math.abs(px) < 0.055 && y > 0.5 && y < 0.72) return [190, 136, 108];
    if (shoulders < 1) return mix([210, 62, 70], [120, 26, 42], step(-1, 1, px / 0.34));
    return null;
  };
  if (kind === 'green') return [...(person() ?? mix([52, 176, 74], [40, 150, 62], y)), 255];
  if (kind === 'night') {
    let c = mix([10, 14, 38], [54, 30, 74], y);
    for (let i = 0; i < 14; i++) {
      const lx = hash(i, 3), ly = 0.35 + 0.5 * hash(i, 4), d = Math.hypot((x - lx) * aspect, y - ly), tint = [[255, 170, 70], [90, 200, 255], [255, 70, 150]][i % 3];
      c = c.map((v, k) => v + tint[k] * (Math.exp(-d * d * 900) + 0.22 * Math.exp(-d * d * 60)));
    }
    return [...c, 255];
  }
  // photo: sky, sun, hills, meadow, a person, and patches of clear colours
  let c = mix([64, 128, 206], [250, 214, 176], step(0, 0.62, y));
  const sun = Math.hypot((x - 0.74) * aspect, y - 0.3);
  c = c.map((v, i) => v + [255, 226, 170][i] * Math.exp(-sun * sun * 60) * 0.9);
  const far = 0.56 + 0.05 * Math.sin(x * 9) + 0.02 * Math.sin(x * 23), near = 0.7 + 0.05 * Math.sin(x * 5 + 2);
  if (y > far) c = mix([92, 122, 132], [70, 100, 84], step(far, near, y));
  if (y > near) c = mix([84, 132, 52], [38, 74, 26], step(near, 1, y));
  if (kind === 'photo') {
    const p = person();
    if (p) c = p;
    if (y > 0.9 && x < 0.36) c = [[220, 50, 47], [240, 190, 40], [60, 160, 70], [40, 90, 200], [128, 128, 128], [245, 245, 245]][Math.floor(x / 0.06)];
  } else if (x > 0.3 && x < 0.7 && y > 0.3 && y < 0.62) c = mix([240, 240, 235], [200, 120, 90], y);
  return [...c, 255];
}

const made = new Map<string, Uint8Array>();
export function picture(kind: Kind, w: number, h: number): Uint8Array {
  const key = `${kind}${w}x${h}`;
  let px = made.get(key);
  if (px) return px;
  px = new Uint8Array(w * h * 4);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const c = colorAt(kind, (x + 0.5) / w, (y + 0.5) / h, w / h), n = kind === 'logo' ? 0 : (hash(x, y) - 0.5) * 7;
    px[i] = clamp(c[0] + n); px[i + 1] = clamp(c[1] + n); px[i + 2] = clamp(c[2] + n); px[i + 3] = c[3];
  }
  made.set(key, px);
  return px;
}

export const MEDIA: Record<string, { kind: Kind; type: 'video' | 'image'; width: number; height: number }> = {
  photo: { kind: 'photo', type: 'video', width: 1280, height: 720 },
  night: { kind: 'night', type: 'video', width: 1280, height: 720 },
  green: { kind: 'green', type: 'video', width: 1280, height: 720 },
  portrait: { kind: 'portrait', type: 'video', width: 540, height: 960 },
  logo: { kind: 'logo', type: 'image', width: 400, height: 400 },
  red: { kind: 'red', type: 'video', width: 1280, height: 720 },
  blue: { kind: 'blue', type: 'video', width: 1280, height: 720 },
};
