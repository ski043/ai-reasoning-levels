// The whale's skin atlas, drawn in code: constellations, fine gold Art Deco lines, a clock
// glyph on the belly and sunbursts on fins and fluke.
// Channels: R = gold line, G = star light, B = twinkle phase.
import * as THREE from 'three';
import {
  ATLAS,
  ATLAS_BODY_H,
  ATLAS_FIN_H,
  ATLAS_FIN_Y,
  ATLAS_FLUKE_H,
  ATLAS_FLUKE_Y,
  BODY_LEN,
  EYE_U,
  EYE_Y,
  FIN_LEN,
  FLUKE_HALF,
  MOUTH,
  finEdges,
  flukeEdges,
  surfacePoint,
  thetaAtY,
  tubercleList,
} from './anatomy';
import { rng } from './shared';

/** A position on the atlas plus the local pixel-per-metre scale, so lines keep a physical width. */
interface P {
  x: number;
  y: number;
  sx: number;
  sy: number;
}
type Map2 = (a: number, b: number) => P;

export function createSkinPattern(anisotropy: number): THREE.CanvasTexture {
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = ATLAS;
    const g = c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, ATLAS, ATLAS);
    return { c, g };
  };
  const lines = make();
  const stars = make();
  const phase = make();
  lines.g.globalCompositeOperation = 'lighten';
  stars.g.globalCompositeOperation = 'lighten';
  const rand = rng(365);

  // Circumference per u, used to turn metres into atlas pixels around the body.
  const circ: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i <= 200; i++) {
    let len = 0;
    const u = i / 200;
    surfacePoint(u, 0, a);
    for (let k = 1; k <= 48; k++) {
      surfacePoint(u, (k / 48) * Math.PI * 2, b);
      len += a.distanceTo(b);
      a.copy(b);
    }
    circ.push(Math.max(2.4, len));
  }
  const bodyMap: Map2 = (u, theta) => ({
    x: u * ATLAS,
    y: (theta / (Math.PI * 2)) * ATLAS_BODY_H,
    sx: ATLAS / BODY_LEN,
    sy: ATLAS_BODY_H / circ[Math.round(Math.min(1, Math.max(0, u)) * 200)],
  });
  const bodyMirror: Map2 = (u, theta) => bodyMap(u, Math.PI * 2 - theta);
  const finMap =
    (upper: boolean): Map2 =>
    (v, c) => {
      const [le, te] = finEdges(Math.min(0.97, Math.max(0, v)));
      return {
        x: v * (ATLAS - 4) + 2,
        y: ATLAS_FIN_Y + (upper ? ATLAS_FIN_H : 0) + c * (ATLAS_FIN_H - 2) + 1,
        sx: ATLAS / FIN_LEN,
        sy: ATLAS_FIN_H / Math.max(0.9, le - te),
      };
    };
  const flukeMap =
    (upper: boolean): Map2 =>
    (s, c) => {
      const [le, te] = flukeEdges(s);
      return {
        x: ((s + 1) / 2) * (ATLAS - 4) + 2,
        y: ATLAS_FLUKE_Y + (upper ? ATLAS_FLUKE_H : 0) + c * (ATLAS_FLUKE_H - 2) + 1,
        sx: ATLAS / (FLUKE_HALF * 2),
        sy: ATLAS_FLUKE_H / Math.max(0.8, le - te),
      };
    };

  /** Stroke through atlas points with a width in metres, tapering at both ends. */
  function strokePts(pts: P[], width: number, level: number, taper = 0.25) {
    const g = lines.g;
    g.fillStyle = `rgb(${Math.round(255 * level)},${Math.round(255 * level)},${Math.round(255 * level)})`;
    const n = pts.length;
    const half = (i: number) => {
      const t = i / (n - 1);
      const k = taper > 0 ? Math.min(1, Math.min(t, 1 - t) / taper) : 1;
      return (width * 0.41) * (0.3 + 0.7 * k);
    };
    for (let i = 0; i < n - 1; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      const sx = (p.sx + q.sx) / 2;
      const sy = (p.sy + q.sy) / 2;
      const dx = (q.x - p.x) / sx;
      const dy = (q.y - p.y) / sy;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const w0 = half(i);
      const w1 = half(i + 1);
      g.beginPath();
      g.moveTo(p.x + nx * w0 * sx, p.y + ny * w0 * sy);
      g.lineTo(q.x + nx * w1 * sx, q.y + ny * w1 * sy);
      g.lineTo(q.x - nx * w1 * sx, q.y - ny * w1 * sy);
      g.lineTo(p.x - nx * w0 * sx, p.y - ny * w0 * sy);
      g.closePath();
      g.fill();
      g.beginPath();
      g.ellipse(q.x, q.y, w1 * sx, w1 * sy, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  /** Smooth curve through control coordinates (Catmull-Rom in map space). */
  function curve(map: Map2, pts: [number, number][], width: number, level: number, taper = 0.25) {
    const out: P[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const steps = 24;
      for (let k = 0; k < steps + (i === pts.length - 2 ? 1 : 0); k++) {
        const t = k / steps;
        const f = (a0: number, a1: number, a2: number, a3: number) =>
          0.5 *
          (2 * a1 +
            (-a0 + a2) * t +
            (2 * a0 - 5 * a1 + 4 * a2 - a3) * t * t +
            (-a0 + 3 * a1 - 3 * a2 + a3) * t * t * t);
        out.push(map(f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])));
      }
    }
    strokePts(out, width, level, taper);
  }
  const both = (pts: [number, number][], width: number, level: number, taper = 0.25) => {
    curve(bodyMap, pts, width, level, taper);
    curve(bodyMirror, pts, width, level, taper);
  };

  /** A star: bright core, soft halo and (for big ones) four fine rays. */
  function star(p: P, radius: number, level = 1) {
    const g = stars.g;
    const rx = radius * p.sx;
    const ry = radius * p.sy;
    g.save();
    g.translate(p.x, p.y);
    g.scale(rx, ry);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 2.6);
    const v = (k: number) => `rgb(${Math.round(255 * k * level)},${Math.round(255 * k * level)},${Math.round(255 * k * level)})`;
    grd.addColorStop(0, v(1));
    grd.addColorStop(0.3, v(0.85));
    grd.addColorStop(0.46, v(0.2));
    grd.addColorStop(1, '#000');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 2.6, 0, Math.PI * 2);
    g.fill();
    if (radius > 0.11) {
      g.fillStyle = v(0.45);
      for (const [w, h] of [
        [3.4, 0.14],
        [0.14, 3.4],
      ]) {
        g.beginPath();
        g.moveTo(-w, 0);
        g.lineTo(0, -h);
        g.lineTo(w, 0);
        g.lineTo(0, h);
        g.closePath();
        g.fill();
      }
    }
    g.restore();
    const ph = Math.round(rand() * 255);
    phase.g.fillStyle = `rgb(${ph},${ph},${ph})`;
    phase.g.beginPath();
    phase.g.ellipse(p.x, p.y, rx * 3.6, ry * 3.6, 0, 0, Math.PI * 2);
    phase.g.fill();
  }

  function constellation(map: Map2, pts: [number, number][], edges: [number, number][], scale = 1) {
    const ps = pts.map((q) => map(q[0], q[1]));
    for (const [i, j] of edges) {
      const out: P[] = [];
      for (let k = 0; k <= 16; k++) {
        const t = k / 16;
        out.push(map(pts[i][0] + (pts[j][0] - pts[i][0]) * t, pts[i][1] + (pts[j][1] - pts[i][1]) * t));
      }
      // Leave a small gap around each star, like an engraved star chart.
      strokePts(out.slice(1, -1), 0.045 * scale, 0.72, 0);
    }
    ps.forEach((p, i) => {
      const r = (i % 3 === 0 ? 0.17 : 0.1 + rand() * 0.04) * scale;
      star(p, r);
      if (i % 3 === 0) {
        const ring: P[] = [];
        for (let k = 0; k <= 28; k++) {
          const an = (k / 28) * Math.PI * 2;
          ring.push({ ...p, x: p.x + Math.cos(an) * 0.4 * scale * p.sx, y: p.y + Math.sin(an) * 0.4 * scale * p.sy });
        }
        strokePts(ring, 0.028, 0.6, 0);
      }
    });
  }
  const chain = (n: number): [number, number][] => Array.from({ length: n - 1 }, (_, i) => [i, i + 1]);

  // ---- body -------------------------------------------------------------

  // Long speed lines sweeping from the shoulder to the tail.
  for (let k = 0; k < 3; k++) {
    const t = 1.22 + k * 0.13;
    both(
      [
        [0.33 + k * 0.025, t + 0.02],
        [0.47, t + 0.04],
        [0.62, t + 0.16],
        [0.78, t + 0.26],
        [0.93 - k * 0.025, t + 0.2],
      ],
      0.085 - k * 0.022,
      1 - k * 0.25,
    );
  }
  // Double piping where the dark back meets the pale belly.
  both(
    [
      [0.3, Math.PI - 1.33],
      [0.45, Math.PI - 1.08],
      [0.6, Math.PI - 0.88],
      [0.76, Math.PI - 0.72],
      [0.9, Math.PI - 0.8],
    ],
    0.075,
    0.95,
  );
  both(
    [
      [0.34, Math.PI - 1.22],
      [0.45, Math.PI - 0.99],
      [0.6, Math.PI - 0.79],
      [0.76, Math.PI - 0.62],
      [0.86, Math.PI - 0.66],
    ],
    0.035,
    0.7,
  );
  // Smile line, just under the lip.
  {
    const pts: [number, number][] = [0.03, 0.07, 0.11, 0.15, 0.19, 0.225, 0.255, 0.278, 0.295].map((u) => [
      u,
      thetaAtY(u, MOUTH(u) - 0.17),
    ]);
    both(pts, 0.05, 0.75, 0.12);
  }
  // Deco lashes: concentric arcs with rays above each eye.
  for (const map of [bodyMap, bodyMirror]) {
    const c = map(EYE_U, thetaAtY(EYE_U, EYE_Y));
    const at = (ang: number, r: number): P => ({
      ...c,
      x: c.x - Math.cos(ang) * r * c.sx,
      // "Up" on the flank means toward theta = 0 on the left and theta = 2pi on the right.
      y: c.y + (map === bodyMap ? -1 : 1) * Math.sin(ang) * r * c.sy,
    });
    for (const [r, w, lv, from, to] of [
      [1.9, 0.08, 0.95, 0.22, 0.82],
      [2.22, 0.04, 0.7, 0.27, 0.77],
    ]) {
      const pts: P[] = [];
      for (let k = 0; k <= 40; k++) pts.push(at(Math.PI * (from + (to - from) * (k / 40)), r));
      strokePts(pts, w, lv, 0.3);
    }
    for (let i = 0; i < 7; i++) {
      const ang = Math.PI * (0.31 + 0.38 * (i / 6));
      const r1 = i === 3 ? 2.95 : i % 2 ? 2.58 : 2.75;
      const pts: P[] = [];
      for (let k = 0; k <= 6; k++) pts.push(at(ang, 2.34 + (r1 - 2.34) * (k / 6)));
      strokePts(pts, 0.035, 0.7, 0.3);
      star(at(ang, r1 + 0.16), i === 3 ? 0.11 : 0.06);
    }
  }
  // Forehead medallion (mirrored halves make the full sun).
  for (const map of [bodyMap, bodyMirror]) {
    const c = map(0.165, 0);
    const dir = map === bodyMap ? 1 : -1;
    const at = (ang: number, r: number): P => ({
      ...c,
      x: c.x - Math.cos(ang) * r * c.sx,
      y: c.y + dir * Math.sin(ang) * r * c.sy,
    });
    for (const [r, w] of [
      [0.42, 0.06],
      [0.68, 0.03],
    ]) {
      const pts: P[] = [];
      for (let k = 0; k <= 30; k++) pts.push(at((Math.PI * k) / 30, r));
      strokePts(pts, w, 0.9, 0);
    }
    for (let i = 0; i <= 6; i++) {
      const ang = (Math.PI * i) / 6;
      const r1 = i % 2 ? 1.15 : 1.55;
      const pts: P[] = [];
      for (let k = 0; k <= 6; k++) pts.push(at(ang, 0.8 + (r1 - 0.8) * (k / 6)));
      strokePts(pts, 0.04, 0.8, 0.3);
    }
    star(at(0, 0), 0.16);
  }
  // Nested chevrons along the back.
  for (let i = 0; i < 6; i++) {
    const u0 = 0.345 + i * 0.038;
    both(
      [
        [u0, 0],
        [u0 + 0.022, 0.2],
        [u0 + 0.05, 0.4],
      ],
      0.05 - i * 0.004,
      0.9 - i * 0.07,
      0.1,
    );
  }
  // Constellations on the flanks, mirrored.
  const sky: [number, number][][] = [
    [[0.34, 0.66], [0.375, 0.92], [0.41, 0.74], [0.45, 0.98], [0.478, 0.72], [0.425, 0.52]],
    [[0.525, 0.9], [0.555, 0.62], [0.6, 0.8], [0.625, 1.1], [0.58, 1.14]],
    [[0.66, 0.48], [0.7, 0.76], [0.738, 0.56], [0.775, 0.86], [0.825, 0.68]],
    [[0.835, 1.12], [0.87, 0.94], [0.9, 1.22], [0.94, 1.02]],
    [[0.05, 1.02], [0.096, 0.86], [0.138, 1.08], [0.188, 0.9], [0.214, 0.66]],
    [[0.312, 1.62], [0.35, 1.46], [0.392, 1.66], [0.436, 1.54]],
    [[0.545, 2.02], [0.6, 2.2], [0.65, 1.98], [0.7, 2.24], [0.752, 2.1]],
    [[0.15, 2.78], [0.215, 2.5], [0.275, 2.76], [0.345, 2.46], [0.41, 2.72], [0.485, 2.52]],
  ];
  for (const pts of sky) {
    constellation(bodyMap, pts, chain(pts.length));
    constellation(bodyMirror, pts, chain(pts.length));
  }

  // The clock glyph on the belly: it reads just before midnight, seen from below.
  {
    const uc = 0.585;
    const c = bodyMap(uc, Math.PI);
    const at = (ang: number, r: number): P => {
      // ang 0 points to the head (twelve o'clock).
      const x = c.x - Math.cos(ang) * r * c.sx;
      const y = c.y + Math.sin(ang) * r * c.sy;
      return { ...c, x, y };
    };
    for (const [r, w, lv] of [
      [1.75, 0.1, 1],
      [1.45, 0.035, 0.8],
      [0.34, 0.04, 0.8],
    ]) {
      const pts: P[] = [];
      for (let k = 0; k <= 96; k++) pts.push(at((k / 96) * Math.PI * 2, r));
      strokePts(pts, w, lv, 0);
    }
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      strokePts([at(ang, i % 3 === 0 ? 1.05 : 1.22), at(ang, 1.4)], i % 3 === 0 ? 0.11 : 0.05, 1, 0);
    }
    const hand = (ang: number, len: number, w: number) => {
      const pts: P[] = [];
      for (let k = 0; k <= 8; k++) pts.push(at(ang, -0.22 + (len + 0.22) * (k / 8)));
      strokePts(pts, w, 1, 0.45);
    };
    // Five to twelve, as read from below.
    hand(0.52, 1.3, 0.13);
    hand(0.04, 0.9, 0.19);
    star(at(0, 0), 0.16);
    for (let i = 0; i < 4; i++) star(at((i / 4) * Math.PI * 2 + Math.PI / 4, 2.05), 0.09);
  }
  // Art Deco fan spreading from the clock toward the tail.
  for (let i = 0; i < 5; i++) {
    const spread = i * 0.19;
    both(
      [
        [0.632, Math.PI - spread * 0.55],
        [0.69, Math.PI - spread * 0.8],
        [0.78 - i * 0.012, Math.PI - spread],
      ],
      0.055,
      0.9 - i * 0.08,
    );
    star(bodyMap(0.792 - i * 0.012, Math.PI - spread), i % 2 ? 0.09 : 0.13);
    if (i) star(bodyMirror(0.792 - i * 0.012, Math.PI - spread), i % 2 ? 0.09 : 0.13);
  }
  for (const [u, w] of [
    [0.69, 0.04],
    [0.745, 0.028],
  ]) {
    both(
      [
        [u + 0.012, Math.PI],
        [u, Math.PI - 0.35],
        [u - 0.022, Math.PI - 0.72],
      ],
      w,
      0.75,
      0,
    );
  }

  // Glowing tubercles and a dusting of faint stars.
  for (const t of tubercleList()) {
    if (t.theta >= 0) star(bodyMap(t.u, t.theta), 0.085, 0.9);
    else star(bodyMap(t.u, Math.PI * 2 + t.theta), 0.085, 0.9);
  }
  for (let i = 0; i < 1500; i++) {
    const u = 0.03 + rand() * 0.93;
    const th = rand() < 0.75 ? Math.pow(rand(), 0.8) * 1.9 : 1.9 + rand() * 1.2;
    const big = rand() < 0.04;
    star(bodyMap(u, rand() < 0.5 ? th : Math.PI * 2 - th), big ? 0.07 : 0.018 + rand() * 0.022, big ? 0.9 : 0.35 + rand() * 0.45);
  }

  // ---- pectoral fins ----------------------------------------------------
  for (const upper of [false, true]) {
    const map = finMap(upper);
    curve(map, [[0.08, 0.1], [0.35, 0.09], [0.65, 0.11], [0.95, 0.3]], 0.07, 1);
    curve(map, [[0.12, 0.22], [0.4, 0.2], [0.65, 0.25], [0.88, 0.42]], 0.032, 0.7);
    curve(map, [[0.1, 0.86], [0.4, 0.82], [0.7, 0.78], [0.93, 0.62]], 0.045, 0.8);
    constellation(
      map,
      [[0.26, 0.48], [0.38, 0.64], [0.5, 0.42], [0.63, 0.6], [0.75, 0.43], [0.86, 0.52]],
      chain(6),
    );
    for (let i = 0; i < 5; i++) {
      const c = 0.28 + i * 0.12;
      curve(map, [[0.06, 0.52], [0.12, 0.5 + (c - 0.5) * 0.6], [0.19 - Math.abs(i - 2) * 0.012, c]], 0.035, 0.8);
    }
    for (let k = 0; k < 5; k++) star(map((0.97 + Math.PI * 2 * k) / 37, 0.05), 0.085);
    for (let i = 0; i < 90; i++) star(map(0.08 + rand() * 0.86, 0.15 + rand() * 0.7), 0.018 + rand() * 0.02, 0.6);
  }

  // ---- fluke ------------------------------------------------------------
  for (const upper of [false, true]) {
    const map = flukeMap(upper);
    for (const sgn of [-1, 1]) {
      curve(map, [[0, 0.9], [sgn * 0.3, 0.88], [sgn * 0.62, 0.84], [sgn * 0.93, 0.62]], 0.075, 1, 0.08);
      curve(map, [[0, 0.79], [sgn * 0.3, 0.77], [sgn * 0.6, 0.72], [sgn * 0.82, 0.56]], 0.032, 0.7, 0.1);
      curve(map, [[sgn * 0.08, 0.1], [sgn * 0.4, 0.12], [sgn * 0.72, 0.2], [sgn * 0.93, 0.42]], 0.045, 0.8);
      for (const [s, c] of [
        [0.1, 0.74],
        [0.24, 0.72],
        [0.4, 0.68],
        [0.56, 0.64],
        [0.73, 0.55],
      ]) {
        curve(map, [[sgn * 0.015, 0.2], [sgn * s * 0.55, 0.2 + (c - 0.2) * 0.62], [sgn * s, c]], 0.045, 0.9, 0.3);
        star(map(sgn * s, c), 0.1);
      }
    }
    for (const r of [0.1, 0.17]) {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) {
        const an = Math.PI * (k / 8);
        pts.push([Math.cos(an) * r, 0.2 + Math.sin(an) * r * 2.2]);
      }
      curve(map, pts, 0.035, 0.85, 0);
    }
    star(map(0, 0.2), 0.2);
  }

  // ---- composite into one RGB texture ------------------------------------
  const tint = (layer: ReturnType<typeof make>, colour: string) => {
    layer.g.globalCompositeOperation = 'multiply';
    layer.g.fillStyle = colour;
    layer.g.fillRect(0, 0, ATLAS, ATLAS);
  };
  tint(lines, '#f00');
  tint(stars, '#0f0');
  tint(phase, '#00f');
  const { c: atlas, g: out } = make();
  // A hair of blur keeps fine diagonals smooth when the whale is close (skipped where unsupported).
  out.filter = 'blur(0.8px)';
  out.drawImage(lines.c, 0, 0);
  out.filter = 'none';
  out.globalCompositeOperation = 'lighter';
  out.drawImage(stars.c, 0, 0);
  out.drawImage(phase.c, 0, 0);

  const texture = new THREE.CanvasTexture(atlas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}
