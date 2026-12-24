import * as THREE from "three";

export interface ProceduralTextures {
  parquetMap: THREE.CanvasTexture;
  parquetBump: THREE.CanvasTexture;
  rugMap: THREE.CanvasTexture;
  plaidMap: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  wallPlasterMap: THREE.CanvasTexture;
  paintingMap: THREE.CanvasTexture;
  clockFaceMap: THREE.CanvasTexture;
  ledgerMap: THREE.CanvasTexture;
  plaqueRedButtonMap: THREE.CanvasTexture;
  plaqueLightSwitchMap: THREE.CanvasTexture;
  plaqueRoom48Map: THREE.CanvasTexture;
  giftMaps: THREE.CanvasTexture[];
  glowSprite: THREE.CanvasTexture;
  snowflakeSprite: THREE.CanvasTexture;
  frostCornerMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function configureRepeat(
  tex: THREE.CanvasTexture,
  rx: number,
  ry: number,
  isColor: boolean,
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function createParquetTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const [cColor, ctx] = makeCanvas(size, size);
  const [cBump, bctx] = makeCanvas(size, size);

  ctx.fillStyle = "#3a2214";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#202020";
  bctx.fillRect(0, 0, size, size);

  const plankW = 64;
  const plankH = 16;
  const tones = ["#5c3720", "#4f2d19", "#694127", "#482815", "#613a22", "#55321c"];

  // Classic warm staggered parquet / plank flooring with fine wood grain
  for (let row = 0; row < size / plankH; row++) {
    const offset = (row % 2) * (plankW / 2);
    for (let col = -1; col <= size / plankW + 1; col++) {
      const x = col * plankW + offset;
      const y = row * plankH;
      const toneIdx = Math.abs(row * 7 + col * 13) % tones.length;
      ctx.fillStyle = tones[toneIdx];
      ctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);

      // Subtle wood grain lines
      ctx.strokeStyle = "rgba(28, 14, 7, 0.24)";
      ctx.lineWidth = 1;
      for (let g = 0; g < 3; g++) {
        const gy = y + 3 + g * 4 + ((col + row) % 2);
        ctx.beginPath();
        ctx.moveTo(x + 2, gy);
        ctx.lineTo(x + plankW - 2, gy);
        ctx.stroke();
      }

      // Highlight bevel
      ctx.fillStyle = "rgba(255, 214, 170, 0.06)";
      ctx.fillRect(x + 1, y + 1, plankW - 2, 2);

      // Bump height
      bctx.fillStyle = "#c8c8c8";
      bctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);
    }
  }

  const map = configureRepeat(new THREE.CanvasTexture(cColor), 6, 6, true);
  const bump = configureRepeat(new THREE.CanvasTexture(cBump), 6, 6, false);
  return { map, bump };
}

function createNordicRugTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);

  // Rich burgundy wool base
  ctx.fillStyle = "#6c1820";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle woven noise
  for (let y = 0; y < 512; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(255,230,200,0.035)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(0, y, 512, 2);
  }

  // Concentric ornate Christmas borders
  const borders = [
    { inset: 14, width: 10, color: "#d4a454" },
    { inset: 32, width: 22, color: "#193c2c" },
    { inset: 60, width: 6, color: "#e5c37b" },
    { inset: 74, width: 3, color: "#f0e3cb" },
  ];
  for (const b of borders) {
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.width;
    ctx.strokeRect(b.inset, b.inset, 512 - b.inset * 2, 512 - b.inset * 2);
  }

  // Repeating diamond border motif along green band
  ctx.fillStyle = "#e5c37b";
  for (let i = 48; i < 470; i += 24) {
    const drawDiamond = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
    };
    drawDiamond(i, 32, 6);
    drawDiamond(i, 480, 6);
    drawDiamond(32, i, 6);
    drawDiamond(480, i, 6);
  }

  // Central medallion & 8-pointed Nordic star
  ctx.save();
  ctx.translate(256, 256);

  ctx.fillStyle = "#193c2c";
  ctx.beginPath();
  ctx.arc(0, 0, 108, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#e2bc72";
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = "#7e1e26";
  ctx.beginPath();
  ctx.arc(0, 0, 82, 0, Math.PI * 2);
  ctx.fill();

  // Nordic snowflake star
  ctx.strokeStyle = "#f2dfb5";
  ctx.lineWidth = 5;
  for (let k = 0; k < 8; k++) {
    ctx.save();
    ctx.rotate((k * Math.PI) / 4);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -68);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.lineTo(-14, -52);
    ctx.moveTo(0, -40);
    ctx.lineTo(14, -52);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = "#e5c37b";
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();

  // Corner pine stars
  ctx.restore();
  const corners = [
    [118, 118],
    [394, 118],
    [118, 394],
    [394, 394],
  ];
  for (const [cx, cy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = "#e5c37b";
    ctx.lineWidth = 3;
    for (let k = 0; k < 4; k++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(0, 22);
      ctx.stroke();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPlaidTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#7d1922";
  ctx.fillRect(0, 0, 256, 256);

  // Tartan bands
  ctx.fillStyle = "rgba(18, 60, 42, 0.78)";
  for (let i = 0; i < 256; i += 64) {
    ctx.fillRect(i, 0, 24, 256);
    ctx.fillRect(0, i, 256, 24);
  }

  ctx.fillStyle = "rgba(232, 193, 108, 0.85)";
  for (let i = 44; i < 256; i += 64) {
    ctx.fillRect(i, 0, 4, 256);
    ctx.fillRect(0, i, 256, 4);
  }

  ctx.fillStyle = "rgba(246, 236, 215, 0.5)";
  for (let i = 10; i < 256; i += 64) {
    ctx.fillRect(i, 0, 2, 256);
    ctx.fillRect(0, i, 256, 2);
  }

  return configureRepeat(new THREE.CanvasTexture(canvas), 2, 2, true);
}

function createStoneTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const [cColor, ctx] = makeCanvas(size, size);
  const [cBump, bctx] = makeCanvas(size, size);

  // Warm mortar base
  ctx.fillStyle = "#48423c";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#1c1c1c";
  bctx.fillRect(0, 0, size, size);

  const stoneColors = ["#7c746b", "#6b645c", "#8c8276", "#5e574f", "#736b61", "#857a6d"];
  const rows = 10;
  const rowH = size / rows;

  for (let r = 0; r < rows; r++) {
    let x = (r % 2) * -32;
    let idx = 0;
    while (x < size) {
      const w = 66 + ((r * 31 + idx * 47) % 44);
      const h = rowH - 6;
      const y = r * rowH + 3;
      const color = stoneColors[(r * 5 + idx * 3) % stoneColors.length];

      // Rounded stone block
      const rad = 8;
      const drawRounded = (target: CanvasRenderingContext2D, fill: string) => {
        target.fillStyle = fill;
        target.beginPath();
        target.roundRect(x + 3, y, w - 6, h, rad);
        target.fill();
      };
      drawRounded(ctx, color);
      drawRounded(bctx, "#d2d2d2");

      // Subtle mineral highlight
      ctx.fillStyle = "rgba(255, 240, 220, 0.08)";
      ctx.fillRect(x + 8, y + 4, w - 18, 6);

      x += w;
      idx++;
    }
  }

  return {
    map: configureRepeat(new THREE.CanvasTexture(cColor), 1.6, 2.6, true),
    bump: configureRepeat(new THREE.CanvasTexture(cBump), 1.6, 2.6, false),
  };
}

function createWallPlasterTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#eadfc9";
  ctx.fillRect(0, 0, 256, 256);

  // Authentic organic warm lime-plaster micro-texture (no regular striping)
  const prng = (seed: number) => {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  for (let i = 0; i < 2400; i++) {
    const x = prng(i * 3 + 1) * 256;
    const y = prng(i * 3 + 2) * 256;
    const r = 1.5 + prng(i * 3 + 3) * 5.5;
    ctx.fillStyle = i % 2 === 0 ? "rgba(176, 148, 112, 0.045)" : "rgba(255, 250, 240, 0.055)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 3, 2, true);
}

function createAlpinePaintingTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 360);

  // Twilight alpine sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 230);
  sky.addColorStop(0, "#101b36");
  sky.addColorStop(0.55, "#263c68");
  sky.addColorStop(1, "#c87b56");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 360);

  // Moon & stars
  ctx.fillStyle = "#fff4d2";
  ctx.beginPath();
  ctx.arc(388, 72, 22, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 45; i++) {
    ctx.fillStyle = `rgba(255,248,225,${0.4 + (i % 5) * 0.12})`;
    ctx.fillRect((i * 89) % 500, (i * 37) % 140, 2, 2);
  }

  // Distant snowy peaks
  ctx.fillStyle = "#3a4c6e";
  ctx.beginPath();
  ctx.moveTo(0, 240);
  ctx.lineTo(95, 118);
  ctx.lineTo(185, 210);
  ctx.lineTo(290, 95);
  ctx.lineTo(410, 205);
  ctx.lineTo(512, 130);
  ctx.lineTo(512, 360);
  ctx.lineTo(0, 360);
  ctx.closePath();
  ctx.fill();

  // Snow highlight slopes
  ctx.fillStyle = "#dde7f5";
  ctx.beginPath();
  ctx.moveTo(95, 118);
  ctx.lineTo(132, 168);
  ctx.lineTo(92, 160);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(290, 95);
  ctx.lineTo(342, 164);
  ctx.lineTo(286, 152);
  ctx.closePath();
  ctx.fill();

  // Snowy valley foreground
  const snow = ctx.createLinearGradient(0, 210, 0, 360);
  snow.addColorStop(0, "#cfdcf0");
  snow.addColorStop(1, "#8ca3c4");
  ctx.fillStyle = snow;
  ctx.beginPath();
  ctx.moveTo(0, 238);
  ctx.quadraticCurveTo(220, 210, 512, 252);
  ctx.lineTo(512, 360);
  ctx.lineTo(0, 360);
  ctx.closePath();
  ctx.fill();

  // Cozy alpine chalet in snow
  ctx.fillStyle = "#4d2f1e";
  ctx.fillRect(186, 224, 96, 54);
  ctx.fillStyle = "#e6eef8";
  ctx.beginPath();
  ctx.moveTo(172, 228);
  ctx.lineTo(234, 186);
  ctx.lineTo(296, 228);
  ctx.closePath();
  ctx.fill();

  // Glowing golden chalet windows
  ctx.fillStyle = "#ffcb6b";
  ctx.fillRect(202, 240, 18, 18);
  ctx.fillRect(246, 240, 18, 18);
  ctx.fillRect(226, 250, 14, 28);

  // Pine silhouettes
  const pines = [
    [62, 275, 42],
    [110, 290, 52],
    [358, 282, 48],
    [418, 296, 60],
    [468, 278, 40],
  ];
  for (const [px, py, ph] of pines) {
    ctx.fillStyle = "#163024";
    ctx.beginPath();
    ctx.moveTo(px, py - ph);
    ctx.lineTo(px - ph * 0.36, py);
    ctx.lineTo(px + ph * 0.36, py);
    ctx.closePath();
    ctx.fill();
  }

  // Painterly brush varnish overlay
  ctx.strokeStyle = "rgba(255, 240, 200, 0.08)";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 344);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createClockFaceTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#f5ead2";
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#5a4222";
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.strokeStyle = "#2b1e10";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(128, 128, 102, 0, Math.PI * 2);
  ctx.stroke();

  const numerals = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  ctx.fillStyle = "#22170c";
  ctx.font = "bold 20px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6 - Math.PI / 2;
    const x = 128 + Math.cos(angle) * 82;
    const y = 128 + Math.sin(angle) * 82;
    ctx.fillText(numerals[i], x, y);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLedgerTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 340);
  // Open parchment pages
  ctx.fillStyle = "#f3e5c8";
  ctx.fillRect(0, 0, 512, 340);

  // Center binding crease
  const grad = ctx.createLinearGradient(236, 0, 276, 0);
  grad.addColorStop(0, "rgba(60,35,15,0)");
  grad.addColorStop(0.5, "rgba(60,35,15,0.38)");
  grad.addColorStop(1, "rgba(60,35,15,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(236, 0, 40, 340);

  ctx.fillStyle = "#3c2313";
  ctx.font = "bold 22px Georgia, serif";
  ctx.fillText("Suite 48 Guest Ledger", 26, 46);
  ctx.font = "italic 16px Georgia, serif";
  ctx.fillText("Winter Reservations", 288, 46);

  // Ruled lines & script entries
  ctx.strokeStyle = "rgba(120, 82, 46, 0.35)";
  ctx.lineWidth = 1.5;
  for (let y = 76; y < 310; y += 26) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(234, y);
    ctx.moveTo(280, y);
    ctx.lineTo(488, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#5b3720";
  ctx.font = "italic 15px Georgia, serif";
  const entries = [
    "Dec 24 — C. Dickens",
    "Dec 27 — A. Lovelace",
    "Jan 02 — N. Tesla",
    "Jan 06 — M. Curie",
  ];
  entries.forEach((line, idx) => {
    ctx.fillText(line, 28, 96 + idx * 52);
  });

  ctx.fillStyle = "#8a222b";
  ctx.font = "bold 16px Georgia, serif";
  ctx.fillText("Click to Reserve →", 300, 152);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBrassPlaqueTexture(title: string, subtitle?: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 192);
  const bg = ctx.createLinearGradient(0, 0, 512, 192);
  bg.addColorStop(0, "#d7b164");
  bg.addColorStop(0.5, "#f0d28b");
  bg.addColorStop(1, "#b4893e");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 192);

  ctx.strokeStyle = "#4d3411";
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 488, 168);

  // Corner brass rivets
  ctx.fillStyle = "#6e4c19";
  for (const [rx, ry] of [
    [30, 30],
    [482, 30],
    [30, 162],
    [482, 162],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#2b1a06";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = subtitle ? "bold 46px Georgia, serif" : "bold 54px Georgia, serif";
  ctx.fillText(title, 256, subtitle ? 76 : 98);
  if (subtitle) {
    ctx.font = "italic 28px Georgia, serif";
    ctx.fillText(subtitle, 256, 134);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGiftWrapTextures(): THREE.CanvasTexture[] {
  const specs = [
    { bg: "#9e1c24", accent: "#e8c674", style: "stripes" },
    { bg: "#184a36", accent: "#f0d794", style: "dots" },
    { bg: "#1e365c", accent: "#d9e4f5", style: "stars" },
    { bg: "#c9963e", accent: "#7c1820", style: "stripes" },
  ] as const;

  return specs.map((s) => {
    const [canvas, ctx] = makeCanvas(128, 128);
    ctx.fillStyle = s.bg;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = s.accent;

    if (s.style === "stripes") {
      for (let i = -128; i < 256; i += 20) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 8, 0);
        ctx.lineTo(i + 136, 128);
        ctx.lineTo(i + 128, 128);
        ctx.closePath();
        ctx.fill();
      }
    } else if (s.style === "dots") {
      for (let y = 12; y < 128; y += 24) {
        for (let x = 12; x < 128; x += 24) {
          ctx.beginPath();
          ctx.arc(x + ((y / 24) % 2) * 12, y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      for (let y = 16; y < 128; y += 32) {
        for (let x = 16; x < 128; x += 32) {
          ctx.fillRect(x - 5, y - 1, 10, 2);
          ctx.fillRect(x - 1, y - 5, 2, 10);
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

function createGlowSprite(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.28, "rgba(255, 244, 214, 0.72)");
  grad.addColorStop(0.6, "rgba(255, 216, 148, 0.18)");
  grad.addColorStop(1, "rgba(255, 200, 120, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createSnowflakeSprite(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.96)");
  grad.addColorStop(0.45, "rgba(235, 246, 255, 0.65)");
  grad.addColorStop(1, "rgba(220, 238, 255, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createFrostCornerTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  // Delicate frost vignette around window glass edges
  const grad = ctx.createRadialGradient(128, 128, 74, 128, 128, 175);
  grad.addColorStop(0, "rgba(220, 240, 255, 0)");
  grad.addColorStop(0.75, "rgba(220, 240, 255, 0.05)");
  grad.addColorStop(1, "rgba(232, 246, 255, 0.32)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(): ProceduralTextures {
  const parquet = createParquetTextures();
  const stone = createStoneTextures();
  const rugMap = createNordicRugTexture();
  const plaidMap = createPlaidTexture();
  const wallPlasterMap = createWallPlasterTexture();
  const paintingMap = createAlpinePaintingTexture();
  const clockFaceMap = createClockFaceTexture();
  const ledgerMap = createLedgerTexture();
  const plaqueRedButtonMap = createBrassPlaqueTexture("Christmas Magic", "Press the Red Button");
  const plaqueLightSwitchMap = createBrassPlaqueTexture("Lights");
  const plaqueRoom48Map = createBrassPlaqueTexture("Suite 48", "Snowglobe Conservatory");
  const giftMaps = createGiftWrapTextures();
  const glowSprite = createGlowSprite();
  const snowflakeSprite = createSnowflakeSprite();
  const frostCornerMap = createFrostCornerTexture();

  const all: THREE.Texture[] = [
    parquet.map,
    parquet.bump,
    stone.map,
    stone.bump,
    rugMap,
    plaidMap,
    wallPlasterMap,
    paintingMap,
    clockFaceMap,
    ledgerMap,
    plaqueRedButtonMap,
    plaqueLightSwitchMap,
    plaqueRoom48Map,
    ...giftMaps,
    glowSprite,
    snowflakeSprite,
    frostCornerMap,
  ];

  return {
    parquetMap: parquet.map,
    parquetBump: parquet.bump,
    rugMap,
    plaidMap,
    stoneMap: stone.map,
    stoneBump: stone.bump,
    wallPlasterMap,
    paintingMap,
    clockFaceMap,
    ledgerMap,
    plaqueRedButtonMap,
    plaqueLightSwitchMap,
    plaqueRoom48Map,
    giftMaps,
    glowSprite,
    snowflakeSprite,
    frostCornerMap,
    dispose: () => {
      for (const tex of all) {
        tex.dispose();
      }
    },
  };
}
