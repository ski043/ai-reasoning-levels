import * as THREE from "three";

/**
 * 100% procedural Canvas2D PBR textures for Suite 49.
 * Zero downloaded images or external textures.
 */

export interface SuiteTextureSet {
  herringboneMap: THREE.CanvasTexture;
  herringboneBump: THREE.CanvasTexture;
  walnutMap: THREE.CanvasTexture;
  walnutBump: THREE.CanvasTexture;
  plasterMap: THREE.CanvasTexture;
  plasterBump: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  rugMap: THREE.CanvasTexture;
  tartanMap: THREE.CanvasTexture;
  frostAlphaMap: THREE.CanvasTexture;
  constellationEmissiveMap: THREE.CanvasTexture;
  paintingMap: THREE.CanvasTexture;
  clockFaceMap: THREE.CanvasTexture;
  ledgerMap: THREE.CanvasTexture;
  suitePlaqueMap: THREE.CanvasTexture;
  buttonPlaqueMap: THREE.CanvasTexture;
  giftWrapMaps: THREE.CanvasTexture[];
  snowflakeMap: THREE.CanvasTexture;
  glowSpriteMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createHerringboneTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const [b, bctx] = makeCanvas(size, size);

  ctx.fillStyle = "#5c3b20";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);

  const plankW = 64;
  const plankH = 16;
  const palette = ["#6e4826", "#7a522c", "#634021", "#855b33", "#5a391c"];

  let seed = 49;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let row = -8; row < 40; row++) {
    for (let col = -8; col < 16; col++) {
      const isA = (row + col) % 2 === 0;
      const x = col * plankW + (row % 2) * (plankW / 2);
      const y = row * plankH;

      ctx.save();
      bctx.save();
      ctx.translate(x, y);
      bctx.translate(x, y);
      const angle = isA ? Math.PI / 4 : -Math.PI / 4;
      ctx.rotate(angle);
      bctx.rotate(angle);

      const base = palette[Math.floor(rand() * palette.length)];
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, plankW - 1.5, plankH - 1.5);

      // Subtle wood grain streaks
      for (let g = 0; g < 6; g++) {
        ctx.fillStyle =
          rand() > 0.5 ? "rgba(32,18,7,0.16)" : "rgba(215,165,105,0.1)";
        const gy = rand() * (plankH - 3);
        ctx.fillRect(1, gy, plankW - 3, 1.3);
      }

      // Plank seams
      ctx.strokeStyle = "rgba(24, 13, 5, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(0, 0, plankW - 1, plankH - 1);

      bctx.fillStyle = `rgb(${155 + Math.floor(rand() * 35)}, ${155 + Math.floor(rand() * 35)}, ${155 + Math.floor(rand() * 35)})`;
      bctx.fillRect(1, 1, plankW - 2.5, plankH - 2.5);
      bctx.strokeStyle = "#222222";
      bctx.lineWidth = 2;
      bctx.strokeRect(0, 0, plankW - 1, plankH - 1);

      ctx.restore();
      bctx.restore();
    }
  }

  return [
    finalizeTexture(c, 4, 4, true),
    finalizeTexture(b, 4, 4, false),
  ];
}

function createWalnutTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bctx] = makeCanvas(512, 512);

  ctx.fillStyle = "#3f2616";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#888888";
  bctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y++) {
    const wave =
      Math.sin(y * 0.045) * 0.5 +
      Math.sin(y * 0.13 + 1.4) * 0.3 +
      Math.sin(y * 0.31) * 0.2;
    const r = Math.floor(62 + wave * 18);
    const g = Math.floor(37 + wave * 11);
    const bl = Math.floor(21 + wave * 7);
    ctx.fillStyle = `rgb(${r},${g},${bl})`;
    ctx.fillRect(0, y, 512, 1);

    const bv = Math.floor(128 + wave * 42);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, y, 512, 1);
  }

  // Fine horizontal pores
  for (let i = 0; i < 420; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193) % 512;
    const w = 30 + ((i * 43) % 120);
    ctx.fillStyle = i % 3 === 0 ? "rgba(18,9,4,0.22)" : "rgba(120,76,42,0.12)";
    ctx.fillRect(x, y, w, 1.5);
  }

  return [
    finalizeTexture(c, 2, 2, true),
    finalizeTexture(b, 2, 2, false),
  ];
}

function createPlasterTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bctx] = makeCanvas(512, 512);

  ctx.fillStyle = "#dfd1bc";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 512, 512);

  let s = 1337;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };

  for (let i = 0; i < 2200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 4 + rand() * 24;
    const light = rand() > 0.5;
    ctx.fillStyle = light
      ? "rgba(255, 246, 232, 0.06)"
      : "rgba(130, 108, 84, 0.055)";
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();

    bctx.fillStyle = light
      ? "rgba(210, 210, 210, 0.08)"
      : "rgba(55, 55, 55, 0.08)";
    bctx.beginPath();
    bctx.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    bctx.fill();
  }

  return [
    finalizeTexture(c, 3, 2, true),
    finalizeTexture(b, 3, 2, false),
  ];
}

function createStoneTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bctx] = makeCanvas(512, 512);

  // Warm recessed mortar
  ctx.fillStyle = "#5b5349";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#222222";
  bctx.fillRect(0, 0, 512, 512);

  const stoneColors = [
    "#8e8376",
    "#7b7064",
    "#9c9082",
    "#6e655b",
    "#85796a",
    "#a59887",
  ];
  let s = 777;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };

  const rows = 8;
  const rowH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    let x = (r % 2) * -32;
    while (x < 512) {
      const w = 56 + rand() * 58;
      const h = rowH - 7;
      const col = stoneColors[Math.floor(rand() * stoneColors.length)];

      const drawStone = (
        g: CanvasRenderingContext2D,
        fill: string,
        sx: number,
        sy: number,
        sw: number,
        sh: number
      ) => {
        g.fillStyle = fill;
        g.beginPath();
        g.roundRect(sx + 3, sy + 3, sw - 6, sh, 9);
        g.fill();
      };

      drawStone(ctx, col, x, r * rowH, w, h);

      // Subtle mineral speckles
      for (let k = 0; k < 18; k++) {
        ctx.fillStyle =
          rand() > 0.5 ? "rgba(255,248,236,0.08)" : "rgba(35,30,25,0.1)";
        ctx.fillRect(x + 6 + rand() * (w - 14), r * rowH + 5 + rand() * (h - 8), 4, 3);
      }

      const bv = Math.floor(175 + rand() * 65);
      drawStone(bctx, `rgb(${bv},${bv},${bv})`, x, r * rowH, w, h);

      x += w;
    }
  }

  return [
    finalizeTexture(c, 2, 3, true),
    finalizeTexture(b, 2, 3, false),
  ];
}

function createRugTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 768);

  // Deep crimson base
  ctx.fillStyle = "#6c181d";
  ctx.fillRect(0, 0, 1024, 768);

  // Subtle woven textile crosshatch
  ctx.fillStyle = "rgba(255, 224, 178, 0.04)";
  for (let y = 0; y < 768; y += 4) {
    ctx.fillRect(0, y, 1024, 1);
  }
  for (let x = 0; x < 1024; x += 4) {
    ctx.fillRect(x, 0, 1, 768);
  }

  // Ornate multi-band borders (gold, evergreen, ivory)
  const drawBorder = (inset: number, color: string, lineWidth: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(inset, inset, 1024 - inset * 2, 768 - inset * 2);
  };

  drawBorder(22, "#d8a854", 12);
  drawBorder(42, "#1c3d2d", 24);
  drawBorder(68, "#e9d5b2", 6);
  drawBorder(86, "#d8a854", 5);
  drawBorder(112, "#4a0f14", 16);

  // Border repeating golden diamonds
  ctx.fillStyle = "#e0b35e";
  for (let x = 70; x < 960; x += 44) {
    for (const y of [42, 726]) {
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x + 9, y);
      ctx.lineTo(x, y + 9);
      ctx.lineTo(x - 9, y);
      ctx.closePath();
      ctx.fill();
    }
  }
  for (let y = 80; y < 690; y += 44) {
    for (const x of [42, 982]) {
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x + 9, y);
      ctx.lineTo(x, y + 9);
      ctx.lineTo(x - 9, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Center Nordic Christmas Star Medallion
  const cx = 512;
  const cy = 384;
  ctx.save();
  ctx.translate(cx, cy);

  // Deep forest diamond medallion
  ctx.fillStyle = "#183728";
  ctx.beginPath();
  ctx.moveTo(0, -210);
  ctx.lineTo(290, 0);
  ctx.lineTo(0, 210);
  ctx.lineTo(-290, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#dfb25c";
  ctx.lineWidth = 8;
  ctx.stroke();

  // Inner crimson diamond
  ctx.fillStyle = "#7a1d22";
  ctx.beginPath();
  ctx.moveTo(0, -140);
  ctx.lineTo(195, 0);
  ctx.lineTo(0, 140);
  ctx.lineTo(-195, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#f0dcb8";
  ctx.lineWidth = 4;
  ctx.stroke();

  // 8-point golden snowflake star
  ctx.strokeStyle = "#f1cf84";
  ctx.lineWidth = 5;
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    const len = i % 2 === 0 ? 105 : 74;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -len);
    ctx.stroke();
    // Snowflake branches
    ctx.beginPath();
    ctx.moveTo(-16, -len * 0.58);
    ctx.lineTo(0, -len * 0.72);
    ctx.lineTo(16, -len * 0.58);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = "#f7dfa0";
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Corner floral stars
  for (const [qx, qy] of [
    [200, 195],
    [824, 195],
    [200, 573],
    [824, 573],
  ]) {
    ctx.save();
    ctx.translate(qx, qy);
    ctx.fillStyle = "#e5ba67";
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(8, -22);
      ctx.lineTo(0, -40);
      ctx.lineTo(-8, -22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  return finalizeTexture(c, 1, 1, true);
}

function createTartanTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#173c2a";
  ctx.fillRect(0, 0, 512, 512);

  // Burgundy bands
  ctx.fillStyle = "rgba(135, 22, 29, 0.72)";
  for (let i = 0; i < 512; i += 128) {
    ctx.fillRect(i, 0, 48, 512);
    ctx.fillRect(0, i, 512, 48);
  }

  // Deep navy bands
  ctx.fillStyle = "rgba(18, 32, 54, 0.45)";
  for (let i = 64; i < 512; i += 128) {
    ctx.fillRect(i, 0, 28, 512);
    ctx.fillRect(0, i, 512, 28);
  }

  // Fine gold & cream accent threads
  ctx.fillStyle = "rgba(235, 195, 102, 0.78)";
  for (let i = 22; i < 512; i += 128) {
    ctx.fillRect(i, 0, 4, 512);
    ctx.fillRect(0, i, 512, 4);
  }
  ctx.fillStyle = "rgba(245, 236, 220, 0.45)";
  for (let i = 76; i < 512; i += 128) {
    ctx.fillRect(i, 0, 2, 512);
    ctx.fillRect(0, i, 512, 2);
  }

  return finalizeTexture(c, 2, 2, true);
}

function createFrostAlphaTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 512, 512);

  // Soft icy frost vignettes tucked gently into the four corners, leaving center crystal clear
  const drawCornerFrost = (cx: number, cy: number, radius: number) => {
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
    grad.addColorStop(0, "rgba(255,255,255,0.52)");
    grad.addColorStop(0.5, "rgba(220,240,255,0.16)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  };

  drawCornerFrost(0, 0, 120);
  drawCornerFrost(512, 0, 120);
  drawCornerFrost(0, 512, 135);
  drawCornerFrost(512, 512, 135);

  // Organic frost stipple crystals clustered near corners
  let s = 9182;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  for (const [cx, cy, dx, dy] of [
    [0, 512, 1, -1],
    [512, 512, -1, -1],
    [0, 0, 1, 1],
    [512, 0, -1, 1],
  ]) {
    for (let k = 0; k < 90; k++) {
      const dist = Math.pow(rand(), 1.6) * 115;
      const ang = rand() * (Math.PI / 2);
      const px = cx + Math.cos(ang) * dist * dx;
      const py = cy + Math.sin(ang) * dist * dy;
      const r = 2 + rand() * 7;
      ctx.fillStyle = `rgba(255,255,255,${(1 - dist / 115) * 0.22})`;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finalizeTexture(c, 1, 1, false);
}

/**
 * Secret glow-in-the-dark golden celestial constellation map painted across the vaulted ceiling!
 * Subtle when lights are ON, magically radiant when the Light Switch is toggled OFF!
 */
function createConstellationEmissiveTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 1024);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle celestial astrolabe rings
  ctx.strokeStyle = "rgba(242, 198, 109, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(512, 512, 390, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(512, 512, 260, 0, Math.PI * 2);
  ctx.stroke();

  // Ecliptic dashed arc
  ctx.setLineDash([8, 10]);
  ctx.strokeStyle = "rgba(210, 185, 255, 0.32)";
  ctx.beginPath();
  ctx.ellipse(512, 512, 440, 210, 0.32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Hand-drawn constellations
  const constellations: Array<Array<[number, number]>> = [
    // Big Dipper
    [
      [180, 250],
      [250, 230],
      [315, 260],
      [375, 300],
      [385, 370],
      [465, 365],
      [465, 290],
      [375, 300],
    ],
    // Cassiopeia W
    [
      [620, 210],
      [685, 265],
      [740, 225],
      [805, 280],
      [860, 220],
    ],
    // Orion-inspired Alpine Hunter
    [
      [210, 620],
      [310, 645],
      [270, 735],
      [295, 745],
      [320, 755],
      [375, 665],
      [310, 645],
    ],
    [
      [270, 735],
      [230, 855],
      [345, 845],
      [320, 755],
    ],
    // Bethlehem Star Cross
    [
      [680, 650],
      [750, 720],
      [820, 650],
    ],
    [
      [750, 590],
      [750, 850],
    ],
  ];

  for (const chain of constellations) {
    ctx.strokeStyle = "rgba(255, 218, 130, 0.65)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    chain.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    for (const [x, y] of chain) {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, 16);
      grad.addColorStop(0, "rgba(255, 248, 215, 1)");
      grad.addColorStop(0.35, "rgba(255, 212, 118, 0.7)");
      grad.addColorStop(1, "rgba(255, 200, 90, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Scattered star dust
  let s = 4901;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < 240; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = 1.2 + rand() * 3.2;
    ctx.fillStyle =
      i % 5 === 0
        ? "rgba(180, 220, 255, 0.8)"
        : "rgba(255, 232, 175, 0.75)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central compass rose around chandelier mount
  ctx.save();
  ctx.translate(512, 512);
  ctx.strokeStyle = "rgba(255, 215, 128, 0.82)";
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 16; i++) {
    ctx.rotate(Math.PI / 8);
    const len = i % 2 === 0 ? 115 : 68;
    ctx.beginPath();
    ctx.moveTo(0, 24);
    ctx.lineTo(0, len);
    ctx.stroke();
  }
  ctx.restore();

  return finalizeTexture(c, 1, 1, true);
}

function createAlpinePaintingTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 384);

  // Twilight Alpine sky
  const sky = ctx.createLinearGradient(0, 0, 0, 260);
  sky.addColorStop(0, "#101e36");
  sky.addColorStop(0.55, "#264063");
  sky.addColorStop(1, "#c87b55");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 384);

  // Distant snowy peaks
  ctx.fillStyle = "#dce6f2";
  ctx.beginPath();
  ctx.moveTo(0, 260);
  ctx.lineTo(95, 125);
  ctx.lineTo(175, 195);
  ctx.lineTo(275, 85);
  ctx.lineTo(365, 185);
  ctx.lineTo(445, 118);
  ctx.lineTo(512, 210);
  ctx.lineTo(512, 384);
  ctx.lineTo(0, 384);
  ctx.closePath();
  ctx.fill();

  // Mountain shadow facets
  ctx.fillStyle = "#6c85a8";
  ctx.beginPath();
  ctx.moveTo(275, 85);
  ctx.lineTo(240, 250);
  ctx.lineTo(365, 185);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(95, 125);
  ctx.lineTo(75, 255);
  ctx.lineTo(175, 195);
  ctx.closePath();
  ctx.fill();

  // Snowy valley + glowing chalet
  ctx.fillStyle = "#cfdbe8";
  ctx.fillRect(0, 255, 512, 129);

  // Pine silhouettes
  ctx.fillStyle = "#162e23";
  for (const [px, py, sc] of [
    [55, 295, 1.0],
    [95, 310, 1.2],
    [415, 290, 1.1],
    [460, 315, 1.3],
    [155, 285, 0.75],
  ]) {
    ctx.beginPath();
    ctx.moveTo(px, py - 70 * sc);
    ctx.lineTo(px + 24 * sc, py);
    ctx.lineTo(px - 24 * sc, py);
    ctx.closePath();
    ctx.fill();
  }

  // Warm chalet
  ctx.fillStyle = "#3f2618";
  ctx.fillRect(230, 255, 54, 34);
  ctx.fillStyle = "#edf3fa";
  ctx.beginPath();
  ctx.moveTo(222, 258);
  ctx.lineTo(257, 234);
  ctx.lineTo(292, 258);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ffcb66";
  ctx.fillRect(240, 266, 12, 12);
  ctx.fillRect(262, 266, 12, 12);

  // Golden moon
  ctx.fillStyle = "#fff1c6";
  ctx.beginPath();
  ctx.arc(392, 74, 22, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(c, 1, 1, true);
}

function createClockFaceTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const cx = 256;
  const cy = 256;

  // Antique ivory enamel face
  const grad = ctx.createRadialGradient(cx, cy, 20, cx, cy, 240);
  grad.addColorStop(0, "#fdf6e4");
  grad.addColorStop(0.85, "#ebdab8");
  grad.addColorStop(1, "#c8ad7f");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 248, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#3d2a15";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 232, 0, Math.PI * 2);
  ctx.stroke();

  const romans = [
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
  ctx.fillStyle = "#26180a";
  ctx.font = "bold 36px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const rx = cx + Math.cos(a) * 182;
    const ry = cy + Math.sin(a) * 182;
    ctx.fillText(romans[i], rx, ry);

    // Tick marks
    ctx.strokeStyle = "#26180a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 214, cy + Math.sin(a) * 214);
    ctx.lineTo(cx + Math.cos(a) * 228, cy + Math.sin(a) * 228);
    ctx.stroke();
  }

  ctx.font = "italic 22px Georgia, serif";
  ctx.fillStyle = "#6e4e27";
  ctx.fillText("Suite XLIX", cx, cy + 72);

  return finalizeTexture(c, 1, 1, true);
}

function createLedgerTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 384);
  ctx.fillStyle = "#f4e8ce";
  ctx.fillRect(0, 0, 512, 384);

  // Center spine crease
  const spine = ctx.createLinearGradient(236, 0, 276, 0);
  spine.addColorStop(0, "rgba(65,42,18,0)");
  spine.addColorStop(0.5, "rgba(65,42,18,0.34)");
  spine.addColorStop(1, "rgba(65,42,18,0)");
  ctx.fillStyle = spine;
  ctx.fillRect(236, 0, 40, 384);

  // Gold filigree page borders
  ctx.strokeStyle = "#9b7339";
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, 224, 348);
  ctx.strokeRect(270, 18, 224, 348);

  // Left page text
  ctx.fillStyle = "#3c2412";
  ctx.font = "bold 22px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("GUEST LEDGER", 130, 58);
  ctx.font = "italic 16px Georgia, serif";
  ctx.fillStyle = "#7a2424";
  ctx.fillText("Suite 49 · Christmas", 130, 86);

  ctx.strokeStyle = "rgba(110, 82, 48, 0.35)";
  ctx.lineWidth = 1.5;
  for (let y = 120; y <= 330; y += 26) {
    ctx.beginPath();
    ctx.moveTo(36, y);
    ctx.lineTo(224, y);
    ctx.stroke();
  }

  // Right page calendar grid
  ctx.fillStyle = "#3c2412";
  ctx.font = "bold 20px Georgia, serif";
  ctx.fillText("RESERVATIONS", 382, 58);
  ctx.font = "14px Georgia, serif";
  ctx.fillStyle = "#5f4124";
  ctx.fillText("Click to Reserve Stay", 382, 86);

  for (let r = 0; r < 5; r++) {
    for (let col = 0; col < 6; col++) {
      const gx = 290 + col * 31;
      const gy = 114 + r * 34;
      ctx.fillStyle =
        (r + col) % 4 === 0 ? "rgba(138, 32, 36, 0.28)" : "rgba(40, 96, 62, 0.16)";
      ctx.fillRect(gx, gy, 25, 25);
      ctx.strokeStyle = "rgba(110, 82, 48, 0.45)";
      ctx.strokeRect(gx, gy, 25, 25);
    }
  }

  return finalizeTexture(c, 1, 1, true);
}

function createPlaqueTexture(line1: string, line2: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 192);
  const grad = ctx.createLinearGradient(0, 0, 512, 192);
  grad.addColorStop(0, "#d7ab52");
  grad.addColorStop(0.5, "#f0d082");
  grad.addColorStop(1, "#a7792c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 192);

  ctx.strokeStyle = "#4d3210";
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 488, 168);

  ctx.fillStyle = "#2b1906";
  ctx.font = "bold 35px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(line1, 256, 78);

  ctx.font = "italic 26px Georgia, serif";
  ctx.fillText(line2, 256, 134);

  return finalizeTexture(c, 1, 1, true);
}

function createGiftWrapTextures(): THREE.CanvasTexture[] {
  const styles: Array<{ bg: string; accent: string; pattern: "stars" | "stripes" | "dots" }> = [
    { bg: "#8c1a22", accent: "#e8be63", pattern: "stars" },
    { bg: "#1c4a33", accent: "#f2d896", pattern: "stripes" },
    { bg: "#1d3257", accent: "#e9eff8", pattern: "dots" },
    { bg: "#c59843", accent: "#78141c", pattern: "stripes" },
  ];

  return styles.map((st) => {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = st.bg;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = st.accent;

    if (st.pattern === "stripes") {
      ctx.save();
      ctx.rotate(-Math.PI / 6);
      for (let x = -256; x < 512; x += 28) {
        ctx.fillRect(x, -256, 9, 768);
      }
      ctx.restore();
    } else if (st.pattern === "dots") {
      for (let y = 16; y < 256; y += 32) {
        for (let x = 16; x < 256; x += 32) {
          ctx.beginPath();
          ctx.arc(x + ((y / 32) % 2) * 14, y, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      for (let y = 24; y < 256; y += 48) {
        for (let x = 24; x < 256; x += 48) {
          ctx.save();
          ctx.translate(x + ((y / 48) % 2) * 22, y);
          for (let k = 0; k < 4; k++) {
            ctx.rotate(Math.PI / 4);
            ctx.fillRect(-1.5, -10, 3, 20);
          }
          ctx.restore();
        }
      }
    }
    return finalizeTexture(c, 1, 1, true);
  });
}

function createSnowflakeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 58);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(240,248,255,0.85)");
  grad.addColorStop(1, "rgba(240,248,255,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255, 250, 224, 1)");
  grad.addColorStop(0.25, "rgba(255, 220, 145, 0.7)");
  grad.addColorStop(0.6, "rgba(255, 175, 80, 0.2)");
  grad.addColorStop(1, "rgba(255, 150, 60, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSuiteTextures(): SuiteTextureSet {
  const [herringboneMap, herringboneBump] = createHerringboneTextures();
  const [walnutMap, walnutBump] = createWalnutTextures();
  const [plasterMap, plasterBump] = createPlasterTextures();
  const [stoneMap, stoneBump] = createStoneTextures();
  const rugMap = createRugTexture();
  const tartanMap = createTartanTexture();
  const frostAlphaMap = createFrostAlphaTexture();
  const constellationEmissiveMap = createConstellationEmissiveTexture();
  const paintingMap = createAlpinePaintingTexture();
  const clockFaceMap = createClockFaceTexture();
  const ledgerMap = createLedgerTexture();
  const suitePlaqueMap = createPlaqueTexture("SUITE 49", "Alpine Observatory");
  const buttonPlaqueMap = createPlaqueTexture(
    "CHRISTMAS MIRACLE",
    "Press the Red Button"
  );
  const giftWrapMaps = createGiftWrapTextures();
  const snowflakeMap = createSnowflakeTexture();
  const glowSpriteMap = createGlowSpriteTexture();

  const all = [
    herringboneMap,
    herringboneBump,
    walnutMap,
    walnutBump,
    plasterMap,
    plasterBump,
    stoneMap,
    stoneBump,
    rugMap,
    tartanMap,
    frostAlphaMap,
    constellationEmissiveMap,
    paintingMap,
    clockFaceMap,
    ledgerMap,
    suitePlaqueMap,
    buttonPlaqueMap,
    ...giftWrapMaps,
    snowflakeMap,
    glowSpriteMap,
  ];

  return {
    herringboneMap,
    herringboneBump,
    walnutMap,
    walnutBump,
    plasterMap,
    plasterBump,
    stoneMap,
    stoneBump,
    rugMap,
    tartanMap,
    frostAlphaMap,
    constellationEmissiveMap,
    paintingMap,
    clockFaceMap,
    ledgerMap,
    suitePlaqueMap,
    buttonPlaqueMap,
    giftWrapMaps,
    snowflakeMap,
    glowSpriteMap,
    dispose: () => {
      for (const tex of all) {
        tex.dispose();
      }
    },
  };
}
