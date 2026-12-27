// Everything with a picture or lettering on it, painted into one atlas:
// the whale painting, book spines, ledger, guest card, clock faces, record,
// champagne label, button plate, photograph and globe.
import * as THREE from 'three';
import { canvas, fbm, noise, rng, clamp01 } from './textures';

export const ART_W = 4096;
export const ART_H = 2048;

export interface ArtRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 'bbox': the mesh UVs are in metres and get normalised to their bounds. */
  mode: 'unit' | 'bbox';
  rough: number;
  metal: number;
}

export const ART_RECTS: Record<string, ArtRect> = {
  painting: { x: 0, y: 0, w: 1536, h: 918, mode: 'unit', rough: 0.55, metal: 0 },
  books: { x: 0, y: 944, w: 1536, h: 512, mode: 'unit', rough: 0.55, metal: 0.05 },
  ledger_page: { x: 1552, y: 0, w: 1024, h: 720, mode: 'unit', rough: 0.85, metal: 0 },
  guestcard: { x: 2592, y: 0, w: 1024, h: 716, mode: 'unit', rough: 0.7, metal: 0 },
  clockface_grand: { x: 1552, y: 736, w: 512, h: 512, mode: 'unit', rough: 0.3, metal: 0.1 },
  clockface: { x: 2080, y: 736, w: 384, h: 384, mode: 'unit', rough: 0.3, metal: 0.1 },
  dial: { x: 2480, y: 736, w: 256, h: 256, mode: 'unit', rough: 0.3, metal: 0.5 },
  record: { x: 2752, y: 736, w: 512, h: 512, mode: 'unit', rough: 0.24, metal: 0.25 },
  label: { x: 1552, y: 1264, w: 1024, h: 300, mode: 'bbox', rough: 0.6, metal: 0.05 },
  photo: { x: 3280, y: 736, w: 320, h: 424, mode: 'unit', rough: 0.4, metal: 0 },
  plate_text: { x: 0, y: 1480, w: 2048, h: 72, mode: 'bbox', rough: 0.3, metal: 0.85 },
  globe: { x: 0, y: 1568, w: 960, h: 480, mode: 'bbox', rough: 0.45, metal: 0.1 },
};

const SCRIPT = '"Snell Roundhand", "Apple Chancery", "Savoye LET", cursive';
const DISPLAY = '"Didot", "Bodoni 72", "Playfair Display", Georgia, serif';

type G = CanvasRenderingContext2D;

function paper(g: G, w: number, h: number, base: [number, number, number], seed: number) {
  const img = g.createImageData(w, h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const k = 0.93 + (fbm(x / 60 + seed, y / 60, 64, 64, 4) - 0.5) * 0.16 + (noise(x / 1.7, y / 1.7 + seed, 512, 512) - 0.5) * 0.07;
      img.data[i] = base[0] * k;
      img.data[i + 1] = base[1] * k;
      img.data[i + 2] = base[2] * k;
      img.data[i + 3] = 255;
    }
  }
  const [c, cg] = canvas(w, h);
  cg.putImageData(img, 0, 0);
  g.drawImage(c, 0, 0);
}

function roman(n: number): string {
  return ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'][n % 12];
}

function face(g: G, w: number, brand: string) {
  const c = w / 2;
  const gr = g.createRadialGradient(c, c * 0.8, w * 0.05, c, c, c);
  gr.addColorStop(0, '#f6efdc');
  gr.addColorStop(0.8, '#e7dabb');
  gr.addColorStop(1, '#c4ab78');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, w);
  g.strokeStyle = '#3a2a14';
  g.lineWidth = w * 0.006;
  for (const r of [0.475, 0.425, 0.3]) {
    g.beginPath();
    g.arc(c, c, w * r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    g.lineWidth = w * (i % 5 === 0 ? 0.012 : 0.004);
    g.beginPath();
    g.moveTo(c + Math.sin(a) * w * 0.428, c - Math.cos(a) * w * 0.428);
    g.lineTo(c + Math.sin(a) * w * 0.47, c - Math.cos(a) * w * 0.47);
    g.stroke();
  }
  g.fillStyle = '#21160a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 ${w * 0.082}px ${DISPLAY}`;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.save();
    g.translate(c + Math.sin(a) * w * 0.362, c - Math.cos(a) * w * 0.362);
    g.rotate(a > Math.PI / 2 && a < Math.PI * 1.5 ? a + Math.PI : a);
    g.fillText(roman(i), 0, 0);
    g.restore();
  }
  g.strokeStyle = 'rgba(154,116,49,0.55)';
  g.lineWidth = w * 0.004;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath();
    g.moveTo(c + Math.sin(a) * w * 0.07, c - Math.cos(a) * w * 0.07);
    g.lineTo(c + Math.sin(a) * w * (i % 2 ? 0.14 : 0.19), c - Math.cos(a) * w * (i % 2 ? 0.14 : 0.19));
    g.stroke();
  }
  g.fillStyle = '#4a3618';
  g.font = `italic ${w * 0.038}px ${DISPLAY}`;
  g.fillText(brand, c, c + w * 0.215);
  g.font = `${w * 0.024}px ${DISPLAY}`;
  g.fillText('MDCCCCXXIII', c, c - w * 0.215);
}

// ------------------------------------------------------------------ the painting
function painting(g: G, W: number, H: number) {
  const R = rng(1207);
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#050a1f');
  sky.addColorStop(0.42, '#0f2450');
  sky.addColorStop(0.74, '#245a6e');
  sky.addColorStop(0.86, '#8c7a66');
  sky.addColorStop(1, '#c98d55');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);

  const glow = (x: number, y: number, r: number, color: string) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // aurora brush strokes
  g.globalCompositeOperation = 'screen';
  for (let i = 0; i < 90; i++) {
    const x = R() * W * 0.85;
    const y = 80 + Math.sin(x / 230) * 70 + R() * 60;
    const h = 60 + R() * 170;
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(40,120,120,0)');
    gr.addColorStop(0.7, `rgba(${50 + R() * 40},${150 + R() * 60},${140 + R() * 30},0.09)`);
    gr.addColorStop(1, 'rgba(40,120,120,0)');
    g.fillStyle = gr;
    g.fillRect(x, y, 14 + R() * 26, h);
  }
  g.globalCompositeOperation = 'source-over';

  // moon
  const mx = 1300, my = 165, mr = 92;
  glow(mx, my, 420, 'rgba(255,222,160,0.30)');
  glow(mx, my, 170, 'rgba(255,232,185,0.45)');
  g.fillStyle = '#f8e7bd';
  g.beginPath();
  g.arc(mx, my, mr, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 26; i++) {
    const a = R() * 6.28, d = Math.sqrt(R()) * mr * 0.8;
    g.fillStyle = `rgba(196,164,112,${0.12 + R() * 0.2})`;
    g.beginPath();
    g.arc(mx + Math.cos(a) * d, my + Math.sin(a) * d, 3 + R() * 15, 0, Math.PI * 2);
    g.fill();
  }

  // gilded sunburst behind the clock
  const kx = 712, ky = 668;
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const len = i % 2 ? 520 : 900;
    const gr = g.createRadialGradient(kx, ky, 110, kx, ky, len);
    gr.addColorStop(0, 'rgba(232,190,100,0.26)');
    gr.addColorStop(1, 'rgba(232,190,100,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(kx, ky);
    g.arc(kx, ky, len, a - 0.014, a + 0.014);
    g.fill();
  }

  // stars
  for (let i = 0; i < 900; i++) {
    const x = R() * W, y = R() ** 1.4 * H * 0.72;
    const s = R() ** 6 * 3.2 + 0.5;
    g.fillStyle = `rgba(${235 + R() * 20},${225 + R() * 25},${200 + R() * 55},${0.25 + R() * 0.7})`;
    g.beginPath();
    g.arc(x, y, s, 0, Math.PI * 2);
    g.fill();
    if (s > 2.4) {
      glow(x, y, s * 8, 'rgba(255,230,190,0.35)');
      g.strokeStyle = 'rgba(255,236,200,0.6)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x - s * 5, y);
      g.lineTo(x + s * 5, y);
      g.moveTo(x, y - s * 5);
      g.lineTo(x, y + s * 5);
      g.stroke();
    }
  }

  // city under snow
  const skyline = (base: number, color: string, snowColor: string, hmin: number, hmax: number, win: number, seed: number) => {
    const r = rng(seed);
    let x = -20;
    while (x < W) {
      const bw = 40 + r() * 90, bh = hmin + r() * (hmax - hmin);
      const steps = r() < 0.4 ? 3 : 1;
      for (let s = 0; s < steps; s++) {
        const ww = bw * (1 - s * 0.28), hh = bh + s * 24;
        const xx = x + (bw - ww) / 2;
        g.fillStyle = color;
        g.fillRect(xx, base - hh, ww, hh + 10);
        g.fillStyle = snowColor;
        g.fillRect(xx - 2, base - hh - 5, ww + 4, 6);
      }
      for (let wy = base - bh + 14; wy < base - 8; wy += 17) {
        for (let wx = x + 9; wx < x + bw - 10; wx += 15) {
          if (r() < win) {
            g.fillStyle = r() < 0.8 ? '#ffc56e' : '#ffe9b8';
            g.fillRect(wx, wy, 5, 8);
          }
        }
      }
      x += bw + r() * 12;
    }
  };
  skyline(H - 70, '#1c3450', '#8fa9c0', 40, 150, 0.16, 5);
  // distant clock tower
  g.fillStyle = '#152942';
  g.fillRect(150, H - 360, 58, 300);
  g.fillRect(138, H - 376, 82, 30);
  g.beginPath();
  g.moveTo(142, H - 376);
  g.lineTo(179, H - 450);
  g.lineTo(216, H - 376);
  g.fill();
  glow(179, H - 322, 60, 'rgba(255,214,130,0.8)');
  g.fillStyle = '#ffe3a6';
  g.beginPath();
  g.arc(179, H - 322, 20, 0, Math.PI * 2);
  g.fill();
  skyline(H + 4, '#0a1526', '#c6d6e6', 45, 125, 0.24, 17);

  // ---------------- the whale
  const body = new Path2D();
  body.moveTo(214, 372);
  body.bezierCurveTo(232, 236, 500, 178, 760, 222);
  body.bezierCurveTo(960, 256, 1070, 330, 1178, 300);
  body.bezierCurveTo(1222, 286, 1240, 250, 1252, 222);
  // flukes
  body.bezierCurveTo(1208, 196, 1140, 186, 1104, 126);
  body.bezierCurveTo(1176, 130, 1238, 150, 1268, 188);
  body.bezierCurveTo(1288, 138, 1356, 96, 1442, 100);
  body.bezierCurveTo(1414, 170, 1356, 222, 1292, 234);
  body.bezierCurveTo(1282, 300, 1232, 366, 1150, 378);
  body.bezierCurveTo(1010, 398, 900, 486, 690, 508);
  body.bezierCurveTo(470, 530, 290, 488, 226, 418);
  body.bezierCurveTo(208, 398, 208, 386, 214, 372);
  body.closePath();
  g.save();
  g.shadowColor = 'rgba(120,220,230,0.75)';
  g.shadowBlur = 46;
  const bg = g.createLinearGradient(0, 180, 0, 520);
  bg.addColorStop(0, '#2b5584');
  bg.addColorStop(0.3, '#153054');
  bg.addColorStop(0.62, '#0e2242');
  bg.addColorStop(1, '#27466b');
  g.fillStyle = bg;
  g.fill(body);
  g.restore();
  g.save();
  g.clip(body);
  // mottled skin
  for (let i = 0; i < 2600; i++) {
    const x = 200 + R() * 1260, y = 90 + R() * 440;
    g.fillStyle = R() < 0.5 ? `rgba(150,200,230,${R() * 0.07})` : `rgba(3,10,30,${R() * 0.16})`;
    g.beginPath();
    g.ellipse(x, y, 3 + R() * 18, 2 + R() * 7, R() * 0.6 - 0.3, 0, Math.PI * 2);
    g.fill();
  }
  // pale belly with throat grooves
  const belly = new Path2D();
  belly.moveTo(214, 400);
  belly.bezierCurveTo(360, 452, 600, 430, 800, 436);
  belly.bezierCurveTo(960, 438, 1080, 392, 1200, 356);
  belly.lineTo(1200, 560);
  belly.lineTo(200, 560);
  belly.closePath();
  const bl = g.createLinearGradient(0, 420, 0, 520);
  bl.addColorStop(0, '#e9ddc4');
  bl.addColorStop(1, '#8fa5bd');
  g.fillStyle = bl;
  g.fill(belly);
  g.strokeStyle = 'rgba(52,82,120,0.55)';
  g.lineWidth = 2.6;
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.moveTo(228 + i * 6, 408 + i * 11);
    g.bezierCurveTo(360, 450 + i * 11, 560, 442 + i * 10, 760 - i * 22, 448 + i * 8);
    g.stroke();
  }
  // back light
  g.strokeStyle = 'rgba(190,235,240,0.55)';
  g.lineWidth = 7;
  g.filter = 'blur(4px)';
  g.beginPath();
  g.moveTo(220, 366);
  g.bezierCurveTo(240, 244, 500, 188, 758, 232);
  g.bezierCurveTo(960, 266, 1070, 340, 1178, 310);
  g.stroke();
  g.filter = 'none';
  g.restore();
  // mouth, eye
  g.strokeStyle = '#06101f';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(218, 388);
  g.bezierCurveTo(300, 420, 390, 426, 470, 398);
  g.stroke();
  g.fillStyle = '#04070f';
  g.beginPath();
  g.ellipse(486, 372, 15, 12, -0.15, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff3d6';
  g.beginPath();
  g.arc(481, 368, 4, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(170,205,230,0.7)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(486, 376, 24, Math.PI * 1.12, Math.PI * 1.82);
  g.stroke();
  // constellation markings
  const stars: [number, number][] = [[330, 300], [420, 262], [515, 290], [600, 248], [690, 292], [790, 268], [852, 320], [950, 312], [1020, 352], [1105, 338], [1180, 332], [1228, 280], [590, 340], [700, 366]];
  g.strokeStyle = 'rgba(255,214,140,0.4)';
  g.lineWidth = 1.6;
  g.beginPath();
  stars.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
  for (const [x, y] of stars) {
    glow(x, y, 26, 'rgba(255,205,120,0.75)');
    g.fillStyle = '#fff0c4';
    g.beginPath();
    g.arc(x, y, 3 + R() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // long pectoral fin
  const fin = new Path2D();
  fin.moveTo(540, 448);
  fin.bezierCurveTo(520, 540, 440, 620, 356, 652);
  fin.bezierCurveTo(470, 668, 600, 576, 632, 468);
  fin.closePath();
  const fg = g.createLinearGradient(380, 660, 600, 450);
  fg.addColorStop(0, '#9fb8cf');
  fg.addColorStop(1, '#14305a');
  g.fillStyle = fg;
  g.fill(fin);
  g.strokeStyle = 'rgba(190,230,240,0.6)';
  g.lineWidth = 2.5;
  g.stroke(fin);

  // stardust from the blowhole
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 520; i++) {
    const t = R();
    const side = R() < 0.5 ? -1 : 1;
    const spread = R() * (20 + t * 150);
    const x = 520 + side * spread + t * t * 110;
    const y = 232 - Math.sin(t * Math.PI * 0.62) * 190 + spread * 0.35 * R();
    g.fillStyle = `rgba(255,${200 + R() * 55},${120 + R() * 110},${(1 - t) * 0.5 + 0.15})`;
    g.beginPath();
    g.arc(x, y, 0.8 + R() ** 4 * 5, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  // ---------------- the clock it carries
  const cr = 118;
  g.strokeStyle = '#d9b266';
  g.lineWidth = 5;
  for (const [x0, y0] of [[596, 496], [846, 462]]) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + kx) / 2 + (x0 < kx ? -16 : 16), (y0 + ky) / 2 - 10, kx, ky - cr - 30);
    g.stroke();
  }
  glow(kx, ky, 250, 'rgba(255,206,120,0.45)');
  g.strokeStyle = '#d9b266';
  g.lineWidth = 11;
  g.beginPath();
  g.arc(kx, ky - cr - 28, 17, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#b98d42';
  g.fillRect(kx - 17, ky - cr - 14, 34, 18);
  const rim = g.createLinearGradient(kx - cr, ky - cr, kx + cr, ky + cr);
  rim.addColorStop(0, '#f7df9e');
  rim.addColorStop(0.4, '#b0823a');
  rim.addColorStop(0.7, '#e9c677');
  rim.addColorStop(1, '#7c571f');
  g.fillStyle = rim;
  g.beginPath();
  g.arc(kx, ky, cr, 0, Math.PI * 2);
  g.fill();
  const [fc, cg] = canvas(220, 220);
  face(cg, 220, 'Anno Novo');
  g.save();
  g.beginPath();
  g.arc(kx, ky, cr - 14, 0, Math.PI * 2);
  g.clip();
  g.drawImage(fc, kx - cr + 8, ky - cr + 8, (cr - 8) * 2, (cr - 8) * 2);
  g.restore();
  const hand = (turn: number, len: number, w: number) => {
    g.save();
    g.translate(kx, ky);
    g.rotate(turn * Math.PI * 2);
    g.fillStyle = '#1a1208';
    g.beginPath();
    g.moveTo(-w, 14);
    g.lineTo(0, -len);
    g.lineTo(w, 14);
    g.fill();
    g.restore();
  };
  hand((11 + 57 / 60) / 12, 56, 7);
  hand(57 / 60, 88, 4.5);
  g.fillStyle = '#b98d42';
  g.beginPath();
  g.arc(kx, ky, 9, 0, Math.PI * 2);
  g.fill();

  // falling snow
  for (let i = 0; i < 620; i++) {
    const x = R() * W, y = R() * H;
    const s = R() ** 5 * 4.5 + 0.7;
    g.fillStyle = `rgba(235,242,255,${0.15 + R() * 0.55})`;
    g.beginPath();
    g.arc(x, y, s, 0, Math.PI * 2);
    g.fill();
  }

  // brushwork and weave
  const img = g.getImageData(0, 0, W, H);
  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i += 4) {
      const stroke = fbm(x / 22 + fbm(x / 90, y / 90, 32, 32, 3) * 5, y / 7, 256, 256, 3);
      const weave = (Math.sin(x * 1.7) * Math.sin(y * 1.7)) * 0.025;
      const vx = x / W - 0.5, vy = y / H - 0.5;
      const k = 1 + (stroke - 0.5) * 0.2 + weave - (vx * vx + vy * vy) * 0.42;
      img.data[i] = clamp01((img.data[i] / 255) * k) * 255;
      img.data[i + 1] = clamp01((img.data[i + 1] / 255) * k) * 255;
      img.data[i + 2] = clamp01((img.data[i + 2] / 255) * k) * 255;
    }
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(214,176,100,0.9)';
  g.lineWidth = 4;
  g.strokeRect(16, 16, W - 32, H - 32);
  g.font = `italic 30px ${DISPLAY}`;
  g.fillStyle = 'rgba(245,222,170,0.85)';
  g.textAlign = 'right';
  g.fillText('The Year, Carried Gently', W - 40, H - 38);
}

// ------------------------------------------------------------------ books
function books(g: G, W: number, H: number) {
  const titles = ['TIDES', 'ALMANAC', 'CETACEA', 'THE LONG NIGHT', 'WINTER', 'HOURS', 'ODES', 'MIDNIGHT', 'SOUNDINGS', 'THE DEEP', 'ANNALS', 'SNOW', 'VOYAGES',
    'LANTERNS', 'AULD SONGS', 'EPHEMERIS', 'HOROLOGY', 'LEVIATHAN', 'FIRST FOOT', 'RESOLUTIONS', 'JANUARY', 'BELLS', 'NAVIGATION', 'WAKING'];
  const cols = ['#4c1016', '#112a21', '#141f42', '#5c3c14', '#2b1a12', '#6b1f1f', '#0f3a3a', '#8a7650', '#262626', '#45223f', '#1d3b57', '#77501e'];
  const cw = W / 24;
  const R = rng(77);
  for (let i = 0; i < 24; i++) {
    const x = i * cw;
    const base = cols[(i * 5 + 3) % cols.length];
    g.fillStyle = base;
    g.fillRect(x, 0, cw, H);
    // rounded spine shading
    const gr = g.createLinearGradient(x, 0, x + cw, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)');
    gr.addColorStop(0.28, 'rgba(0,0,0,0)');
    gr.addColorStop(0.45, 'rgba(255,240,220,0.12)');
    gr.addColorStop(0.75, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = gr;
    g.fillRect(x, 0, cw, H);
    for (let k = 0; k < 800; k++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,230,200'},${R() * 0.09})`;
      g.fillRect(x + R() * cw, R() * H, 1 + R() * 3, 1 + R() * 2);
    }
    const gold = i % 7 === 3 ? '#e8e0cc' : '#d3aa5a';
    g.fillStyle = gold;
    const style = i % 3;
    for (const y of style === 0 ? [34, 46, H - 70, H - 56] : style === 1 ? [22, 92, H - 96, H - 40] : [56, 64, H - 120]) g.fillRect(x + 3, y, cw - 6, style === 1 ? 6 : 3);
    if (style === 1) {
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(x + 3, 100, cw - 6, H - 200);
      g.fillStyle = gold;
    }
    g.save();
    g.translate(x + cw / 2, H / 2 - 8);
    g.rotate(Math.PI / 2);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const t = titles[i];
    g.font = `600 ${t.length > 10 ? 27 : 33}px ${DISPLAY}`;
    g.fillText(t, 0, 0);
    g.restore();
    g.save();
    g.translate(x + cw / 2, H - 100 + (style === 2 ? 40 : 30));
    g.rotate(Math.PI / 4);
    g.fillRect(-7, -7, 14, 14);
    g.restore();
    // plain swatch used by covers
    g.fillStyle = base;
    g.fillRect(x + cw * 0.2, H - 22, cw * 0.6, 22);
  }
}

// ------------------------------------------------------------------ ledger
function ledger(g: G, W: number, H: number) {
  paper(g, W, H, [240, 228, 196], 3);
  const half = W / 2;
  for (const [x0, dir] of [[0, 1], [half, -1]] as const) {
    const gr = g.createLinearGradient(dir > 0 ? half : half, 0, dir > 0 ? half - 90 : half + 90, 0);
    gr.addColorStop(0, 'rgba(80,55,20,0.45)');
    gr.addColorStop(1, 'rgba(80,55,20,0)');
    g.fillStyle = gr;
    g.fillRect(dir > 0 ? half - 90 : half, 0, 90, H);
    g.strokeStyle = 'rgba(70,95,140,0.35)';
    g.lineWidth = 1.5;
    for (let y = 150; y < H - 40; y += 56) {
      g.beginPath();
      g.moveTo(x0 + 30, y);
      g.lineTo(x0 + half - 30, y);
      g.stroke();
    }
    g.strokeStyle = 'rgba(150,40,40,0.45)';
    for (const x of [118, 122, 420]) {
      g.beginPath();
      g.moveTo(x0 + x, 108);
      g.lineTo(x0 + x, H - 40);
      g.stroke();
    }
    g.fillStyle = '#3b2814';
    g.textAlign = 'center';
    g.font = `600 30px ${DISPLAY}`;
    g.fillText(dir > 0 ? 'REGISTER OF GUESTS' : 'SUITE  365', x0 + half / 2, 58);
    g.fillRect(x0 + 60, 74, half - 120, 2);
    g.font = `600 17px ${DISPLAY}`;
    g.textAlign = 'left';
    g.fillText('ARRIVES', x0 + 34, 102);
    g.fillText('NAME OF GUEST', x0 + 140, 102);
    g.fillText('NIGHTS', x0 + 428, 102);
  }
  const entries = [
    ['2 Jan', 'Mme. Odile Marchetti', '3'], ['14 Feb', 'The Brothers Quill', '1'], ['21 Mar', 'Capt. J. Hollowell', '12'],
    ['1 May', 'Miss Pearl Ashby', '2'], ['21 Jun', 'Prof. I. Vantongeren', '1'], ['9 Aug', 'Mr. & Mrs. Fennimore', '7'],
    ['3 Sep', 'A. Lindqvist, painter', '30'], ['31 Oct', 'Nobody we could see', '1'], ['11 Nov', 'Dr. Sefa Okonjo', '4'],
    ['1 Dec', 'The Year, resting', '30'], ['24 Dec', 'Master T. Byrne (age 6)', '2'], ['31 Dec', 'A very large gentleman', '1'],
  ];
  const R = rng(9);
  entries.forEach(([d, n, k], i) => {
    const x0 = i < 8 ? 0 : half;
    const y = 144 + (i < 8 ? i : i - 8) * 56 + (i >= 8 ? 0 : 0);
    g.fillStyle = ['#17233f', '#1e1a16', '#26314f'][i % 3];
    g.font = `${34 + R() * 4}px ${SCRIPT}`;
    g.textAlign = 'left';
    g.fillText(d, x0 + 30, y + R() * 3);
    g.fillText(n, x0 + 134, y + R() * 3, 280);
    g.fillText(k, x0 + 446, y + R() * 3);
  });
  g.font = `34px ${SCRIPT}`;
  g.fillStyle = '#17233f';
  g.fillText('31 Dec', half + 30, 144 + 4 * 56);
  g.save();
  g.translate(half + 330, H - 170);
  g.rotate(-0.22);
  g.strokeStyle = 'rgba(150,28,34,0.75)';
  g.fillStyle = 'rgba(150,28,34,0.75)';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(0, 0, 74, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 62, 0, Math.PI * 2);
  g.stroke();
  g.textAlign = 'center';
  g.font = `700 28px ${DISPLAY}`;
  g.fillText('PAID IN', 0, -8);
  g.fillText('WONDER', 0, 26);
  g.restore();
  g.font = `italic 30px ${SCRIPT}`;
  g.fillStyle = '#4a3a22';
  g.textAlign = 'center';
  g.fillText('open the ledger to reserve your nights', half * 1.5, H - 40, 440);
}

// ------------------------------------------------------------------ guest card
function guestCard(g: G, W: number, H: number) {
  paper(g, W, H, [247, 239, 216], 11);
  const frame = (i: number, w: number) => {
    g.lineWidth = w;
    g.strokeRect(i, i, W - i * 2, H - i * 2);
  };
  g.strokeStyle = '#a57c33';
  frame(22, 8);
  frame(40, 2);
  for (const [cx, cy, a] of [[40, 40, 0], [W - 40, 40, 1], [W - 40, H - 40, 2], [40, H - 40, 3]]) {
    g.save();
    g.translate(cx, cy);
    g.rotate((a * Math.PI) / 2);
    for (let i = 0; i <= 6; i++) {
      const t = (i / 6) * (Math.PI / 2);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(t) * 56, Math.sin(t) * 56);
      g.lineWidth = 2;
      g.stroke();
    }
    g.beginPath();
    g.arc(0, 0, 62, 0, Math.PI / 2);
    g.lineWidth = 4;
    g.stroke();
    g.restore();
  }
  g.textAlign = 'center';
  g.fillStyle = '#1d2a44';
  g.font = `600 70px ${DISPLAY}`;
  g.fillText('S U I T E   3 6 5', W / 2, 138);
  g.fillStyle = '#8a6526';
  g.font = `28px ${DISPLAY}`;
  g.fillText('THE  YEAR - KEEPER’S  SUITE', W / 2, 184);
  g.fillRect(W / 2 - 150, 206, 300, 3);
  g.fillStyle = '#1a2036';
  g.font = `52px ${SCRIPT}`;
  const lines = ['Dear guest,', 'The old year has to be carried out at midnight.', 'The one who carries it is very large', 'and very gentle. Please do not be alarmed.', 'If you cannot wait, there is a button.'];
  lines.forEach((l, i) => g.fillText(l, W / 2, 282 + i * 72, W - 150));
  g.font = `44px ${SCRIPT}`;
  g.textAlign = 'right';
  g.fillText('— the Management', W - 110, H - 76);
}

function record(g: G, W: number) {
  const c = W / 2;
  g.fillStyle = '#0b0b0d';
  g.fillRect(0, 0, W, W);
  const R = rng(33);
  for (let r = W * 0.19; r < W * 0.49; r += 1.6) {
    g.strokeStyle = `rgba(160,160,175,${0.04 + R() * 0.14})`;
    g.lineWidth = 0.8;
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.stroke();
  }
  for (const a of [0.6, 3.7]) {
    const gr = g.createConicGradient(a, c, c);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.07, 'rgba(255,255,255,0.11)');
    gr.addColorStop(0.14, 'rgba(255,255,255,0)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(c, c, W * 0.49, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#6d1620';
  g.beginPath();
  g.arc(c, c, W * 0.175, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#e2bd6d';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(c, c, W * 0.163, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#f0d491';
  g.textAlign = 'center';
  g.font = `700 ${W * 0.035}px ${DISPLAY}`;
  g.fillText('AULD LANG SYNE', c, c - W * 0.075);
  g.font = `italic ${W * 0.024}px ${DISPLAY}`;
  g.fillText('The Midnight Orchestra', c, c - W * 0.04);
  g.fillText('Year-Keeper Records', c, c + W * 0.065);
  g.font = `${W * 0.022}px ${DISPLAY}`;
  g.fillText('No. 365', c, c + W * 0.11);
  g.fillStyle = '#111';
  g.beginPath();
  g.arc(c, c, W * 0.012, 0, Math.PI * 2);
  g.fill();
}

function label(g: G, W: number, H: number) {
  paper(g, W, H, [240, 230, 200], 21);
  g.strokeStyle = '#a57c33';
  g.lineWidth = 6;
  for (const y of [10, H - 10]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  g.lineWidth = 2;
  for (const y of [22, H - 22]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  const draw = (cx: number) => {
    g.textAlign = 'center';
    g.fillStyle = '#8a6526';
    g.font = `600 30px ${DISPLAY}`;
    g.fillText('MAISON 365', cx, 72);
    g.fillStyle = '#2a1a10';
    g.font = `68px ${SCRIPT}`;
    g.fillText('Réserve de Minuit', cx, 156, 440);
    g.font = `26px ${DISPLAY}`;
    g.fillText('B R U T   ·   C H A M P A G N E', cx, 206);
    g.fillStyle = '#8a6526';
    g.fillRect(cx - 90, 224, 180, 3);
    g.font = `italic 24px ${DISPLAY}`;
    g.fillText('to be opened before the year leaves', cx, 258);
  };
  draw(W * 0.9);
  draw(W * -0.1);
  draw(W * 0.4);
}

function plate(g: G, W: number, H: number) {
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#8d6a2c');
  gr.addColorStop(0.35, '#e8c87e');
  gr.addColorStop(0.7, '#b58c42');
  gr.addColorStop(1, '#735522');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#33220a';
  g.fillRect(0, 7, W, 2);
  g.fillRect(0, H - 9, W, 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 33px ${DISPLAY}`;
  g.fillText('◆  IF YOU CANNOT WAIT  ◆', W * 0.71, H / 2 + 1, W * 0.45);
  g.fillText('◆  IF YOU CANNOT WAIT  ◆', W * 0.21, H / 2 + 1, W * 0.45);
}

function photo(g: G, W: number, H: number) {
  paper(g, W, H, [205, 178, 132], 31);
  const R = rng(4);
  g.fillStyle = '#4a3420';
  const tower = (x: number, w: number, h: number) => g.fillRect(x - w / 2, H - 40 - h, w, h);
  tower(W / 2, 90, 190);
  tower(W / 2, 62, 250);
  tower(W / 2, 30, 300);
  tower(W / 2 - 100, 70, 90);
  tower(W / 2 + 104, 80, 130);
  g.strokeStyle = '#6a4a2a';
  g.lineWidth = 2;
  for (const [x, y, r] of [[70, 90, 46], [250, 70, 34], [262, 170, 24]]) {
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      g.beginPath();
      g.moveTo(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3);
      g.lineTo(x + Math.cos(a) * r * (0.8 + R() * 0.3), y + Math.sin(a) * r * (0.8 + R() * 0.3));
      g.stroke();
    }
  }
  g.fillStyle = '#e8d7ae';
  for (let i = 0; i < 90; i++) g.fillRect(W / 2 - 40 + R() * 80, H - 270 + R() * 220, 3, 5);
  g.strokeStyle = '#efe2c0';
  g.lineWidth = 16;
  g.strokeRect(8, 8, W - 16, H - 16);
  g.fillStyle = '#4a3420';
  g.textAlign = 'center';
  g.font = `italic 24px ${SCRIPT}`;
  g.fillText('New Year, 1923', W / 2, H - 20);
}

function globe(g: G, W: number, H: number) {
  const img = g.createImageData(W, H);
  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i += 4) {
      const u = x / W, v = y / H;
      const n = fbm(u * 7 + fbm(u * 5, v * 3, 5, 3, 3) * 2.4, v * 4, 7, 4, 5);
      const land = n > 0.54;
      const coast = Math.abs(n - 0.54) < 0.008;
      const k = 0.85 + noise(u * 200, v * 100, 200, 100) * 0.25;
      const c = coast ? [70, 45, 20] : land ? [150, 112, 56] : [190, 172, 124];
      img.data[i] = c[0] * k;
      img.data[i + 1] = c[1] * k;
      img.data[i + 2] = c[2] * k;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(60,40,15,0.45)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 16; i++) {
    g.beginPath();
    g.moveTo((i * W) / 16, 0);
    g.lineTo((i * W) / 16, H);
    g.stroke();
  }
  for (let j = 1; j < 8; j++) {
    g.beginPath();
    g.moveTo(0, (j * H) / 8);
    g.lineTo(W, (j * H) / 8);
    g.stroke();
  }
}

function dial(g: G, W: number) {
  const c = W / 2;
  g.fillStyle = '#d8c48e';
  g.fillRect(0, 0, W, W);
  g.fillStyle = '#1a1410';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) {
    const a = -0.3 - i * 0.52;
    const x = c + Math.cos(a) * W * 0.34, y = c + Math.sin(a) * W * 0.34;
    g.beginPath();
    g.arc(x, y, W * 0.075, 0, Math.PI * 2);
    g.fillStyle = '#17120e';
    g.fill();
    g.fillStyle = '#efe3bd';
    g.font = `700 ${W * 0.08}px ${DISPLAY}`;
    g.fillText(String((i + 1) % 10), x, y + 1);
  }
  g.fillStyle = '#efe3bd';
  g.beginPath();
  g.arc(c, c, W * 0.17, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#4a1016';
  g.font = `700 ${W * 0.075}px ${DISPLAY}`;
  g.fillText('365', c, c - 6);
  g.font = `${W * 0.04}px ${DISPLAY}`;
  g.fillText('front desk: 0', c, c + 20);
}

export function artAtlas(): THREE.Texture {
  const [c, g] = canvas(ART_W, ART_H);
  g.fillStyle = '#777';
  g.fillRect(0, 0, ART_W, ART_H);
  const draw = (name: string, fn: (g: G, w: number, h: number) => void) => {
    const r = ART_RECTS[name];
    const [sc, sg] = canvas(r.w, r.h);
    fn(sg, r.w, r.h);
    // bleed a little beyond the rectangle so mipmaps do not pick up neighbours
    g.drawImage(sc, r.x - 6, r.y - 6, r.w + 12, r.h + 12);
    g.drawImage(sc, r.x, r.y);
  };
  draw('painting', painting);
  draw('books', books);
  draw('ledger_page', ledger);
  draw('guestcard', guestCard);
  draw('clockface_grand', (g, w) => face(g, w, 'Year-Keeper & Sons'));
  draw('clockface', (g, w) => face(g, w, 'Year-Keeper'));
  draw('dial', dial);
  draw('record', record);
  draw('label', label);
  draw('photo', photo);
  draw('plate_text', plate);
  draw('globe', globe);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
