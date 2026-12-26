import * as THREE from "three";

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = colorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Herringbone warm walnut parquet floor texture + bump map.
 */
export function createParquetTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);
  const [bCanvas, bCtx] = createCanvas(size, size);

  ctx.fillStyle = "#3a2417";
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#404040";
  bCtx.fillRect(0, 0, size, size);

  const plankW = 64;
  const plankH = 16;
  const tones = ["#5c3a23", "#4e301c", "#664128", "#53341f", "#6e472c", "#472b19"];

  // Classic chevron / herringbone grid
  const step = 64;
  let idx = 0;
  for (let row = -2; row < size / (step / 2) + 4; row++) {
    for (let col = -2; col < size / step + 4; col++) {
      const baseX = col * step;
      const baseY = row * (step / 2);

      for (let half = 0; half < 2; half++) {
        ctx.save();
        bCtx.save();
        const cx = baseX + half * (step / 2);
        const cy = baseY;
        ctx.translate(cx, cy);
        bCtx.translate(cx, cy);
        ctx.rotate(half === 0 ? Math.PI / 4 : -Math.PI / 4);
        bCtx.rotate(half === 0 ? Math.PI / 4 : -Math.PI / 4);

        const tone = tones[(idx++ * 7 + row * 3 + col * 5 + 100) % tones.length];
        ctx.fillStyle = tone;
        ctx.fillRect(1, 1, plankW - 2, plankH - 2);

        // Subtle wood grain streaks
        ctx.strokeStyle = "rgba(26, 13, 6, 0.24)";
        ctx.lineWidth = 1;
        for (let g = 3; g < plankH - 2; g += 3) {
          ctx.beginPath();
          ctx.moveTo(2, g);
          ctx.lineTo(plankW - 3, g + ((idx % 3) - 1) * 0.7);
          ctx.stroke();
        }

        // Plank bevel highlight
        ctx.strokeStyle = "rgba(230, 185, 130, 0.12)";
        ctx.strokeRect(1.5, 1.5, plankW - 3, plankH - 3);

        // Bump height
        bCtx.fillStyle = "#c8c8c8";
        bCtx.fillRect(1.5, 1.5, plankW - 3, plankH - 3);
        bCtx.strokeStyle = "#222222";
        bCtx.lineWidth = 1.5;
        bCtx.strokeRect(0.5, 0.5, plankW - 1, plankH - 1);

        ctx.restore();
        bCtx.restore();
      }
    }
  }

  return {
    map: finalizeTexture(canvas, 5, 5, THREE.SRGBColorSpace),
    bumpMap: finalizeTexture(bCanvas, 5, 5, THREE.NoColorSpace),
  };
}

/**
 * Art Deco midnight-blue silk wallpaper with subtle gold fan/arch filigree.
 */
export function createWallpaperTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size, size);

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "#101b2e");
  grad.addColorStop(0.5, "#15233b");
  grad.addColorStop(1, "#0d1626");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine vertical silk weave
  ctx.fillStyle = "rgba(255, 255, 255, 0.018)";
  for (let x = 0; x < size; x += 4) {
    ctx.fillRect(x, 0, 1, size);
  }

  // Art Deco gold scallop fan arches
  const drawFan = (cx: number, cy: number, r: number) => {
    ctx.strokeStyle = "rgba(205, 168, 92, 0.28)";
    ctx.lineWidth = 1.25;
    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (r * ring) / 4, Math.PI, 0);
      ctx.stroke();
    }
    for (let a = 1; a <= 5; a++) {
      const ang = Math.PI + (Math.PI * a) / 6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      ctx.stroke();
    }
  };

  const stepX = 128;
  const stepY = 128;
  for (let y = 64; y <= size + 64; y += stepY) {
    for (let x = 0; x <= size; x += stepX) {
      drawFan(x, y, 56);
    }
    for (let x = 64; x <= size + 64; x += stepX) {
      drawFan(x, y - 64, 56);
    }
  }

  return finalizeTexture(canvas, 6, 3, THREE.SRGBColorSpace);
}

/**
 * Veined Calacatta marble texture for fireplace & coffee table.
 */
export function createMarbleTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = "#f2eee7";
  ctx.fillRect(0, 0, size, size);

  // Soft cloudy patches
  for (let i = 0; i < 18; i++) {
    const x = (i * 97) % size;
    const y = (i * 151) % size;
    const r = 60 + (i % 5) * 28;
    const g = ctx.createRadialGradient(x, y, 4, x, y, r);
    g.addColorStop(0, "rgba(180, 172, 160, 0.16)");
    g.addColorStop(1, "rgba(242, 238, 231, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  // Organic grey-gold marble veins
  for (let v = 0; v < 14; v++) {
    ctx.beginPath();
    let x = (v * 63) % size;
    let y = 0;
    ctx.moveTo(x, y);
    ctx.strokeStyle =
      v % 3 === 0 ? "rgba(166, 145, 112, 0.28)" : "rgba(110, 114, 122, 0.22)";
    ctx.lineWidth = v % 4 === 0 ? 2.4 : 1.1;
    for (let step = 0; step < 24; step++) {
      x += Math.sin(step * 0.7 + v) * 22 + 8;
      y += size / 24;
      ctx.lineTo(x % (size + 40), y);
    }
    ctx.stroke();
  }

  return finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);
}

/**
 * Woven Art Deco geometric rug texture.
 */
export function createRugTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 384);

  ctx.fillStyle = "#16243a";
  ctx.fillRect(0, 0, 512, 384);

  // Outer burgundy & gold border
  ctx.strokeStyle = "#8a323b";
  ctx.lineWidth = 22;
  ctx.strokeRect(18, 18, 476, 348);

  ctx.strokeStyle = "#caa258";
  ctx.lineWidth = 3;
  ctx.strokeRect(34, 34, 444, 316);
  ctx.strokeRect(46, 46, 420, 292);

  // Corner Deco stepped motifs
  const corners = [
    [46, 46, 1, 1],
    [466, 46, -1, 1],
    [46, 338, 1, -1],
    [466, 338, -1, -1],
  ];
  ctx.strokeStyle = "#d9b772";
  ctx.lineWidth = 2.5;
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * 48);
    ctx.lineTo(cx + dx * 18, cy + dy * 48);
    ctx.lineTo(cx + dx * 18, cy + dy * 18);
    ctx.lineTo(cx + dx * 48, cy + dy * 18);
    ctx.lineTo(cx + dx * 48, cy);
    ctx.stroke();
  }

  // Center sunburst medallion
  const cx = 256;
  const cy = 192;
  ctx.strokeStyle = "rgba(217, 183, 114, 0.55)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 20);
    ctx.lineTo(cx + Math.cos(a) * 118, cy + Math.sin(a) * 86);
    ctx.stroke();
  }

  ctx.fillStyle = "#5f2330";
  ctx.beginPath();
  ctx.ellipse(cx, cy, 42, 32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#e0c078";
  ctx.lineWidth = 3;
  ctx.stroke();

  // Woven textile noise
  ctx.fillStyle = "rgba(255, 250, 235, 0.04)";
  for (let y = 0; y < 384; y += 3) {
    for (let x = (y % 2) * 2; x < 512; x += 4) {
      ctx.fillRect(x, y, 2, 1);
    }
  }

  return finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);
}

/**
 * Balcony limestone tile pavers.
 */
export function createBalconyStoneTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = "#6c707a";
  ctx.fillRect(0, 0, size, size);

  const tiles = 4;
  const t = size / tiles;
  const shades = ["#7d818b", "#727680", "#868a94", "#6e727c"];
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      ctx.fillStyle = shades[(x * 3 + y * 5) % shades.length];
      ctx.fillRect(x * t + 3, y * t + 3, t - 6, t - 6);
      // Stone speckles
      for (let s = 0; s < 35; s++) {
        ctx.fillStyle =
          s % 2 === 0 ? "rgba(255,255,255,0.06)" : "rgba(20,24,32,0.08)";
        ctx.fillRect(
          x * t + 5 + ((s * 29 + x * 17) % (t - 10)),
          y * t + 5 + ((s * 43 + y * 23) % (t - 10)),
          3,
          3
        );
      }
    }
  }

  return finalizeTexture(canvas, 3, 2, THREE.SRGBColorSpace);
}

/**
 * Astronomical clock face with Roman numerals & gilded filigree.
 */
export function createClockFaceTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = "#f4ebd6";
  ctx.beginPath();
  ctx.arc(cx, cy, 248, 0, Math.PI * 2);
  ctx.fill();

  // Outer brass rings
  ctx.strokeStyle = "#8a6830";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 236, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "#22201d";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 212, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 148, 0, Math.PI * 2);
  ctx.stroke();

  // 60 minute ticks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % 5 === 0;
    ctx.strokeStyle = isHour ? "#1e1b16" : "#5e5343";
    ctx.lineWidth = isHour ? 4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (isHour ? 196 : 204), cy + Math.sin(a) * (isHour ? 196 : 204));
    ctx.lineTo(cx + Math.cos(a) * 212, cy + Math.sin(a) * 212);
    ctx.stroke();
  }

  // Roman numerals
  const numerals = [
    "XII",
    "I",
    "II",
    "III",
    "IV",
    "V",
    "VI",
    "VII",
    "VIII",
    "IX",
    "X",
    "XI",
  ];
  ctx.fillStyle = "#1a1712";
  ctx.font = "bold 34px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(numerals[i], cx + Math.cos(a) * 176, cy + Math.sin(a) * 176);
  }

  // Midnight center sky medallion
  const skyGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 140);
  skyGrad.addColorStop(0, "#1c2d4a");
  skyGrad.addColorStop(1, "#0d1729");
  ctx.fillStyle = skyGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 140, 0, Math.PI * 2);
  ctx.fill();

  // Golden astrolabe rings & stars
  ctx.strokeStyle = "rgba(220, 184, 104, 0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 95, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy - 22, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#f5d88e";
  for (let s = 0; s < 28; s++) {
    const sa = s * 2.399;
    const sr = 24 + ((s * 37) % 108);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(sa) * sr, cy + Math.sin(sa) * sr, s % 3 === 0 ? 2.6 : 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#e6c478";
  ctx.font = "600 18px Georgia, serif";
  ctx.fillText("SUITE LVI", cx, cy + 72);

  return finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);
}

/**
 * Framed Art Deco celestial map painting over the bed.
 */
export function createCelestialArtTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 320);

  const bg = ctx.createLinearGradient(0, 0, 512, 320);
  bg.addColorStop(0, "#0b1426");
  bg.addColorStop(0.5, "#152744");
  bg.addColorStop(1, "#0a1120");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 320);

  // Decorative gold border
  ctx.strokeStyle = "#d4af64";
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, 480, 288);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(24, 24, 464, 272);

  // Twin celestial hemispheres
  for (const cx of [164, 348]) {
    const cy = 160;
    ctx.strokeStyle = "rgba(218, 182, 108, 0.75)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 92, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(218, 182, 108, 0.25)";
    ctx.lineWidth = 1;
    for (let r = 24; r < 90; r += 22) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 92, cy + Math.sin(a) * 92);
      ctx.stroke();
    }
  }

  // Constellation lines & bright stars
  const stars = [
    [130, 128],
    [154, 146],
    [186, 134],
    [198, 174],
    [156, 194],
    [318, 136],
    [352, 124],
    [382, 152],
    [364, 190],
    [326, 184],
  ];
  ctx.strokeStyle = "rgba(255, 224, 148, 0.7)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const [x, y] = stars[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.beginPath();
  for (let i = 5; i < 10; i++) {
    const [x, y] = stars[i];
    if (i === 5) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.fillStyle = "#fff1c2";
  for (const [x, y] of stars) {
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crescent moon emblem center top
  ctx.fillStyle = "#e8c474";
  ctx.beginPath();
  ctx.arc(256, 68, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#12213a";
  ctx.beginPath();
  ctx.arc(262, 65, 12, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);
}

/**
 * Glowing ceiling star-chart texture (fades in when chandelier is switched OFF).
 */
export function createCeilingStarChartTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = "rgba(255, 215, 130, 0.55)";
  ctx.lineWidth = 1.5;
  for (const r of [90, 155, 220]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.strokeStyle = "rgba(255, 215, 130, 0.28)";
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 45, cy + Math.sin(a) * 45);
    ctx.lineTo(cx + Math.cos(a) * 230, cy + Math.sin(a) * 230);
    ctx.stroke();
  }

  // Scattered glowing stars
  for (let i = 0; i < 120; i++) {
    const angle = i * 2.39996;
    const radius = 30 + Math.sqrt(i / 120) * 210;
    const sx = cx + Math.cos(angle) * radius;
    const sy = cy + Math.sin(angle) * radius;
    const rad = i % 7 === 0 ? 3.2 : i % 3 === 0 ? 2 : 1.1;
    ctx.fillStyle = i % 5 === 0 ? "rgba(180, 225, 255, 0.9)" : "rgba(255, 232, 168, 0.9)";
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);
}

/**
 * Skyscraper lit window grid texture for midnight skyline towers.
 */
export function createSkylineFacadeTexture(seed: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 256);

  ctx.fillStyle = "#0b111f";
  ctx.fillRect(0, 0, 128, 256);

  const cols = 8;
  const rows = 24;
  const padX = 4;
  const padY = 3;
  const w = 128 / cols;
  const h = 256 / rows;

  const palette = ["#ffd98e", "#ffbe68", "#fff0c4", "#9cc7ff", "#ffe3a3"];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hash = Math.sin((r * 31 + c * 17 + seed * 53) * 12.9898) * 43758.5453;
      const frac = hash - Math.floor(hash);
      if (frac > 0.42) {
        ctx.fillStyle = palette[Math.floor(frac * 100) % palette.length];
        ctx.globalAlpha = 0.45 + (frac - 0.42) * 0.9;
        ctx.fillRect(c * w + padX / 2, r * h + padY / 2, w - padX, h - padY);
      } else {
        ctx.fillStyle = "#141d31";
        ctx.globalAlpha = 0.65;
        ctx.fillRect(c * w + padX / 2, r * h + padY / 2, w - padX, h - padY);
      }
    }
  }
  ctx.globalAlpha = 1;

  return finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);
}

/**
 * Dynamic canvas texture for the monumental Countdown Clock Tower display across the harbor.
 */
export function createTowerClockCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  renderText: (line1: string, line2: string, celebrate: boolean) => void;
} {
  const [canvas, ctx] = createCanvas(512, 256);
  const texture = finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);

  const renderText = (line1: string, line2: string, celebrate: boolean) => {
    ctx.fillStyle = celebrate ? "#221506" : "#0b1324";
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = celebrate ? "#ffd86b" : "#c9a054";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 492, 236);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.fillStyle = celebrate ? "#fff4c2" : "#ffda85";
    ctx.font = celebrate
      ? "bold 62px Georgia, serif"
      : "bold 88px 'Courier New', monospace";
    ctx.fillText(line1, 256, 108);

    ctx.fillStyle = celebrate ? "#ffd35e" : "#9ec4f2";
    ctx.font = "600 28px Georgia, serif";
    ctx.fillText(line2, 256, 188);

    texture.needsUpdate = true;
  };

  renderText("23:58:40", "NEW YEAR'S EVE", false);
  return { canvas, ctx, texture, renderText };
}

/**
 * Engraved brass plaque texture (for Red Button pedestal, Light Switch, Guest Ledger).
 */
export function createPlaqueTexture(
  title: string,
  subtitle: string,
  bg = "#251a0f",
  fg = "#f0cf88"
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 192);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 192);

  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, 488, 168);

  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 40px Georgia, serif";
  ctx.fillText(title, 256, 76);

  ctx.font = "500 26px Georgia, serif";
  ctx.globalAlpha = 0.85;
  ctx.fillText(subtitle, 256, 134);
  ctx.globalAlpha = 1;

  return finalizeTexture(canvas, 1, 1, THREE.SRGBColorSpace);
}

/**
 * Soft circular radial glow sprite texture for fireworks, stars, snow, and confetti.
 */
export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const [canvas, ctx] = createCanvas(size, size);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, "rgba(255, 255, 255, 1)");
  g.addColorStop(0.35, "rgba(255, 255, 255, 0.85)");
  g.addColorStop(0.7, "rgba(255, 255, 255, 0.25)");
  g.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crisp luminous crescent moon with soft lunar halo on transparent canvas.
 */
export function createCrescentMoonTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size, size);

  const halo = ctx.createRadialGradient(128, 128, 26, 128, 128, 120);
  halo.addColorStop(0, "rgba(255, 244, 210, 0.55)");
  halo.addColorStop(0.45, "rgba(170, 206, 255, 0.18)");
  halo.addColorStop(1, "rgba(170, 206, 255, 0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  const [mCanvas, mCtx] = createCanvas(size, size);
  mCtx.fillStyle = "#fff6d8";
  mCtx.beginPath();
  mCtx.arc(128, 128, 48, 0, Math.PI * 2);
  mCtx.fill();

  mCtx.globalCompositeOperation = "destination-out";
  mCtx.beginPath();
  mCtx.arc(146, 118, 44, 0, Math.PI * 2);
  mCtx.fill();

  ctx.drawImage(mCanvas, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
