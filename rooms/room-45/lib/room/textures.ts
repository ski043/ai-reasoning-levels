import * as THREE from "three";

export interface RoomTextures {
  teakAlbedo: THREE.CanvasTexture;
  teakBump: THREE.CanvasTexture;
  floorAlbedo: THREE.CanvasTexture;
  floorRoughness: THREE.CanvasTexture;
  brassAlbedo: THREE.CanvasTexture;
  brassBump: THREE.CanvasTexture;
  steelAlbedo: THREE.CanvasTexture;
  steelBump: THREE.CanvasTexture;
  velvetCrimsonAlbedo: THREE.CanvasTexture;
  velvetEmeraldAlbedo: THREE.CanvasTexture;
  velvetBump: THREE.CanvasTexture;
  rugAlbedo: THREE.CanvasTexture;
  linenAlbedo: THREE.CanvasTexture;
  starChartEmissive: THREE.CanvasTexture;
  depthGaugeFace: THREE.CanvasTexture;
  pressureGaugeFace: THREE.CanvasTexture;
  plaqueRedButton: THREE.CanvasTexture;
  plaqueLightSwitch: THREE.CanvasTexture;
  plaqueDoor45: THREE.CanvasTexture;
  blueprintChart: THREE.CanvasTexture;
  ledgerPage: THREE.CanvasTexture;
  causticMap: THREE.CanvasTexture;
  telegraphDial: THREE.CanvasTexture;
  leviathanSkin: THREE.CanvasTexture;
  leviathanEmissive: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function configureTex(
  canvas: HTMLCanvasElement,
  {
    color = true,
    repeatX = 1,
    repeatY = 1,
  }: { color?: boolean; repeatX?: number; repeatY?: number } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (color) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTeakTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [cA, ctxA] = makeCanvas(512, 512);
  const [cB, ctxB] = makeCanvas(512, 512);
  const rand = seededRandom(4501);

  ctxA.fillStyle = "#3f2416";
  ctxA.fillRect(0, 0, 512, 512);
  ctxB.fillStyle = "#808080";
  ctxB.fillRect(0, 0, 512, 512);

  // Vertical fluted paneling strips with rich warm walnut/teak grain
  const panels = 8;
  const panelW = 512 / panels;
  for (let p = 0; p < panels; p++) {
    const x0 = p * panelW;
    const toneShift = (rand() - 0.5) * 18;
    const grad = ctxA.createLinearGradient(x0, 0, x0 + panelW, 0);
    grad.addColorStop(0, `rgb(${48 + toneShift}, ${26 + toneShift * 0.5}, ${15 + toneShift * 0.3})`);
    grad.addColorStop(0.15, `rgb(${78 + toneShift}, ${44 + toneShift * 0.6}, ${24 + toneShift * 0.4})`);
    grad.addColorStop(0.5, `rgb(${92 + toneShift}, ${53 + toneShift * 0.6}, ${29 + toneShift * 0.4})`);
    grad.addColorStop(0.85, `rgb(${74 + toneShift}, ${41 + toneShift * 0.5}, ${22 + toneShift * 0.3})`);
    grad.addColorStop(1, `rgb(${38 + toneShift}, ${20 + toneShift * 0.4}, ${12 + toneShift * 0.2})`);
    ctxA.fillStyle = grad;
    ctxA.fillRect(x0, 0, panelW, 512);

    const bGrad = ctxB.createLinearGradient(x0, 0, x0 + panelW, 0);
    bGrad.addColorStop(0, "#2a2a2a");
    bGrad.addColorStop(0.12, "#b8b8b8");
    bGrad.addColorStop(0.5, "#e0e0e0");
    bGrad.addColorStop(0.88, "#b0b0b0");
    bGrad.addColorStop(1, "#202020");
    ctxB.fillStyle = bGrad;
    ctxB.fillRect(x0, 0, panelW, 512);

    // Fine wood fibers
    for (let i = 0; i < 42; i++) {
      const fx = x0 + 3 + rand() * (panelW - 6);
      const alpha = 0.08 + rand() * 0.16;
      ctxA.strokeStyle =
        rand() > 0.4
          ? `rgba(25, 11, 5, ${alpha})`
          : `rgba(145, 92, 48, ${alpha * 0.8})`;
      ctxA.lineWidth = 0.8 + rand() * 1.4;
      ctxA.beginPath();
      ctxA.moveTo(fx, 0);
      for (let y = 0; y <= 512; y += 32) {
        ctxA.lineTo(fx + Math.sin(y * 0.02 + i) * 2.2, y);
      }
      ctxA.stroke();
    }

    // Subtle groove shadow between fluted slats
    ctxA.fillStyle = "rgba(14, 6, 3, 0.72)";
    ctxA.fillRect(x0, 0, 2, 512);
    ctxA.fillStyle = "rgba(160, 108, 56, 0.18)";
    ctxA.fillRect(x0 + 2, 0, 1.5, 512);
  }

  return {
    albedo: configureTex(cA, { color: true, repeatX: 3, repeatY: 1 }),
    bump: configureTex(cB, { color: false, repeatX: 3, repeatY: 1 }),
  };
}

function createFloorTextures(): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 1024;
  const [cA, ctxA] = makeCanvas(size, size);
  const [cR, ctxR] = makeCanvas(size, size);
  const rand = seededRandom(4502);

  // Dark oiled teak deck planking
  ctxA.fillStyle = "#26170f";
  ctxA.fillRect(0, 0, size, size);
  ctxR.fillStyle = "#8a8a8a";
  ctxR.fillRect(0, 0, size, size);

  const plankH = 32;
  for (let row = 0; row < size / plankH; row++) {
    const y = row * plankH;
    const offset = (row % 2) * 128;
    for (let col = -1; col < 6; col++) {
      const x = col * 256 + offset;
      const v = (rand() - 0.5) * 16;
      ctxA.fillStyle = `rgb(${54 + v}, ${34 + v * 0.65}, ${22 + v * 0.45})`;
      ctxA.fillRect(x + 1, y + 1, 254, plankH - 2);

      const rv = Math.floor(115 + (rand() - 0.5) * 28);
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(x + 1, y + 1, 254, plankH - 2);

      // Subtle grain streaks
      for (let g = 0; g < 8; g++) {
        ctxA.strokeStyle = `rgba(18, 9, 4, ${0.12 + rand() * 0.14})`;
        ctxA.lineWidth = 1;
        ctxA.beginPath();
        const gy = y + 3 + rand() * (plankH - 6);
        ctxA.moveTo(x + 2, gy);
        ctxA.lineTo(x + 252, gy + (rand() - 0.5) * 2);
        ctxA.stroke();
      }
    }
    // Marine teak caulking line
    ctxA.fillStyle = "#120a06";
    ctxA.fillRect(0, y, size, 2);
  }

  // Central sunken terrazzo & gleaming inlaid brass compass-rose medallion
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 238;

  // Outer brass ring
  ctxA.save();
  ctxA.beginPath();
  ctxA.arc(cx, cy, outerR + 10, 0, Math.PI * 2);
  ctxA.fillStyle = "#c89b4b";
  ctxA.fill();

  ctxR.beginPath();
  ctxR.arc(cx, cy, outerR + 10, 0, Math.PI * 2);
  ctxR.fillStyle = "#3a3a3a";
  ctxR.fill();

  // Deep ocean slate terrazzo disc
  ctxA.beginPath();
  ctxA.arc(cx, cy, outerR, 0, Math.PI * 2);
  const discGrad = ctxA.createRadialGradient(cx, cy, 20, cx, cy, outerR);
  discGrad.addColorStop(0, "#112839");
  discGrad.addColorStop(0.65, "#0c1e2c");
  discGrad.addColorStop(1, "#08141f");
  ctxA.fillStyle = discGrad;
  ctxA.fill();

  ctxR.beginPath();
  ctxR.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctxR.fillStyle = "#525252";
  ctxR.fill();

  // Subtle terrazzo mineral flecks
  ctxA.clip();
  for (let i = 0; i < 600; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * outerR;
    const fx = cx + Math.cos(ang) * rad;
    const fy = cy + Math.sin(ang) * rad;
    ctxA.fillStyle =
      rand() > 0.7
        ? "rgba(210, 174, 102, 0.28)"
        : "rgba(95, 168, 194, 0.16)";
    ctxA.fillRect(fx, fy, 2 + rand() * 3, 2 + rand() * 3);
  }

  // Concentric brass latitude rings
  for (const r of [224, 186, 128, 56]) {
    ctxA.beginPath();
    ctxA.arc(cx, cy, r, 0, Math.PI * 2);
    ctxA.strokeStyle = "#d4a957";
    ctxA.lineWidth = r === 224 ? 3 : 1.8;
    ctxA.stroke();
  }

  // Degree tick marks
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const inner = deg % 30 === 0 ? 188 : deg % 15 === 0 ? 198 : 208;
    ctxA.beginPath();
    ctxA.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
    ctxA.lineTo(cx + Math.cos(rad) * 222, cy + Math.sin(rad) * 222);
    ctxA.strokeStyle = deg % 30 === 0 ? "#e6be70" : "rgba(212, 169, 87, 0.55)";
    ctxA.lineWidth = deg % 30 === 0 ? 2.4 : 1.1;
    ctxA.stroke();
  }

  // 8-point brass compass star
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const len = i % 2 === 0 ? 175 : 122;
    const spread = i % 2 === 0 ? 0.14 : 0.1;

    ctxA.beginPath();
    ctxA.moveTo(cx, cy);
    ctxA.lineTo(cx + Math.cos(a - spread) * 34, cy + Math.sin(a - spread) * 34);
    ctxA.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctxA.closePath();
    ctxA.fillStyle = "#e2bc72";
    ctxA.fill();

    ctxA.beginPath();
    ctxA.moveTo(cx, cy);
    ctxA.lineTo(cx + Math.cos(a + spread) * 34, cy + Math.sin(a + spread) * 34);
    ctxA.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctxA.closePath();
    ctxA.fillStyle = "#9d7430";
    ctxA.fill();
  }

  // Center jewel medallion
  ctxA.beginPath();
  ctxA.arc(cx, cy, 24, 0, Math.PI * 2);
  ctxA.fillStyle = "#0b1c2a";
  ctxA.fill();
  ctxA.lineWidth = 3;
  ctxA.strokeStyle = "#e6c37a";
  ctxA.stroke();

  ctxA.fillStyle = "#e6c37a";
  ctxA.font = "bold 17px Georgia, serif";
  ctxA.textAlign = "center";
  ctxA.textBaseline = "middle";
  ctxA.fillText("45", cx, cy + 1);

  // Cardinal letters
  const cardinals: Array<[string, number]> = [
    ["N", -Math.PI / 2],
    ["E", 0],
    ["S", Math.PI / 2],
    ["W", Math.PI],
  ];
  ctxA.font = "bold 19px Georgia, serif";
  for (const [label, angle] of cardinals) {
    ctxA.fillStyle = "#f0d394";
    ctxA.fillText(
      label,
      cx + Math.cos(angle) * 204,
      cy + Math.sin(angle) * 204
    );
  }
  ctxA.restore();

  // Outer floor border brass pinstripe
  ctxA.strokeStyle = "rgba(210, 165, 84, 0.45)";
  ctxA.lineWidth = 4;
  ctxA.strokeRect(44, 44, size - 88, size - 88);

  return {
    albedo: configureTex(cA, { color: true, repeatX: 1, repeatY: 1 }),
    roughness: configureTex(cR, { color: false, repeatX: 1, repeatY: 1 }),
  };
}

function createBrassTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [cA, ctxA] = makeCanvas(256, 256);
  const [cB, ctxB] = makeCanvas(256, 256);
  const rand = seededRandom(4503);

  const grad = ctxA.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, "#cfa252");
  grad.addColorStop(0.5, "#dfb86b");
  grad.addColorStop(1, "#b4863c");
  ctxA.fillStyle = grad;
  ctxA.fillRect(0, 0, 256, 256);

  ctxB.fillStyle = "#808080";
  ctxB.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y++) {
    const shade = 116 + Math.floor(rand() * 24);
    ctxB.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctxB.fillRect(0, y, 256, 1);

    ctxA.fillStyle =
      rand() > 0.5
        ? `rgba(255, 232, 175, ${rand() * 0.08})`
        : `rgba(80, 52, 14, ${rand() * 0.08})`;
    ctxA.fillRect(0, y, 256, 1);
  }

  return {
    albedo: configureTex(cA, { color: true, repeatX: 2, repeatY: 2 }),
    bump: configureTex(cB, { color: false, repeatX: 2, repeatY: 2 }),
  };
}

function createSteelTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [cA, ctxA] = makeCanvas(512, 512);
  const [cB, ctxB] = makeCanvas(512, 512);
  const rand = seededRandom(4504);

  ctxA.fillStyle = "#162330";
  ctxA.fillRect(0, 0, 512, 512);
  ctxB.fillStyle = "#787878";
  ctxB.fillRect(0, 0, 512, 512);

  // Subtle hammered marine steel patina
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 4 + rand() * 14;
    ctxA.fillStyle =
      rand() > 0.5
        ? `rgba(38, 60, 78, ${0.04 + rand() * 0.05})`
        : `rgba(8, 14, 21, ${0.04 + rand() * 0.06})`;
    ctxA.beginPath();
    ctxA.arc(x, y, r, 0, Math.PI * 2);
    ctxA.fill();
  }

  // Panel seams and rivet rows
  ctxA.strokeStyle = "#0a121a";
  ctxA.lineWidth = 3;
  ctxA.strokeRect(2, 2, 508, 252);
  ctxA.strokeRect(2, 258, 508, 252);

  ctxB.strokeStyle = "#303030";
  ctxB.lineWidth = 4;
  ctxB.strokeRect(2, 2, 508, 252);
  ctxB.strokeRect(2, 258, 508, 252);

  for (const ry of [18, 240, 274, 494]) {
    for (let rx = 20; rx < 500; rx += 32) {
      ctxA.beginPath();
      ctxA.arc(rx, ry, 4.5, 0, Math.PI * 2);
      ctxA.fillStyle = "#243749";
      ctxA.fill();
      ctxA.strokeStyle = "#0b141c";
      ctxA.lineWidth = 1.2;
      ctxA.stroke();

      ctxB.beginPath();
      ctxB.arc(rx, ry, 5, 0, Math.PI * 2);
      ctxB.fillStyle = "#e6e6e6";
      ctxB.fill();
    }
  }

  return {
    albedo: configureTex(cA, { color: true, repeatX: 2, repeatY: 2 }),
    bump: configureTex(cB, { color: false, repeatX: 2, repeatY: 2 }),
  };
}

function createVelvetTextures(): {
  crimson: THREE.CanvasTexture;
  emerald: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const buildColor = (baseHex: string, lightRgba: string, darkRgba: string) => {
    const [c, ctx] = makeCanvas(256, 256);
    const rand = seededRandom(4505);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 3500; i++) {
      ctx.fillStyle = rand() > 0.5 ? lightRgba : darkRgba;
      ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
    }

    // Diamond tufted upholstery sheen
    ctx.strokeStyle = darkRgba;
    ctx.lineWidth = 1.4;
    for (let i = -256; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(i, 256);
      ctx.lineTo(i + 256, 0);
      ctx.stroke();
    }
    return configureTex(c, { color: true, repeatX: 3, repeatY: 2 });
  };

  const [cB, ctxB] = makeCanvas(256, 256);
  ctxB.fillStyle = "#b5b5b5";
  ctxB.fillRect(0, 0, 256, 256);
  ctxB.strokeStyle = "#4d4d4d";
  ctxB.lineWidth = 4;
  for (let i = -256; i <= 512; i += 64) {
    ctxB.beginPath();
    ctxB.moveTo(i, 0);
    ctxB.lineTo(i + 256, 256);
    ctxB.stroke();
    ctxB.beginPath();
    ctxB.moveTo(i, 256);
    ctxB.lineTo(i + 256, 0);
    ctxB.stroke();
  }

  return {
    crimson: buildColor(
      "#6b1c2a",
      "rgba(155, 48, 66, 0.22)",
      "rgba(32, 6, 12, 0.28)"
    ),
    emerald: buildColor(
      "#13433d",
      "rgba(42, 120, 108, 0.22)",
      "rgba(6, 22, 20, 0.28)"
    ),
    bump: configureTex(cB, { color: false, repeatX: 3, repeatY: 2 }),
  };
}

function createRugTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rand = seededRandom(4506);

  ctx.fillStyle = "#18293a";
  ctx.fillRect(0, 0, 512, 512);

  // Geometric Art-Deco concentric border pattern
  ctx.strokeStyle = "#c99a4b";
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 476, 476);

  ctx.strokeStyle = "#7a2332";
  ctx.lineWidth = 18;
  ctx.strokeRect(40, 40, 432, 432);

  ctx.strokeStyle = "#d9b065";
  ctx.lineWidth = 3;
  ctx.strokeRect(58, 58, 396, 396);

  // Art-Deco fan arches in corners and center
  const cx = 256;
  const cy = 256;
  for (let r = 40; r <= 170; r += 26) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 52 === 0 ? "#c99a4b" : "rgba(182, 74, 86, 0.65)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 40);
    ctx.lineTo(cx + Math.cos(a) * 170, cy + Math.sin(a) * 170);
    ctx.strokeStyle = "rgba(217, 176, 101, 0.45)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Soft woven wool grain
  for (let i = 0; i < 7000; i++) {
    ctx.fillStyle =
      rand() > 0.5 ? "rgba(255,244,218,0.045)" : "rgba(4,9,15,0.08)";
    ctx.fillRect(rand() * 512, rand() * 512, 3, 1.5);
  }

  return configureTex(c, { color: true, repeatX: 1, repeatY: 1 });
}

function createLinenTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const rand = seededRandom(4507);
  ctx.fillStyle = "#e9dfd0";
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 256; i += 3) {
    ctx.fillStyle = `rgba(170, 152, 128, ${0.07 + rand() * 0.06})`;
    ctx.fillRect(0, i, 256, 1);
    ctx.fillRect(i, 0, 1, 256);
  }
  return configureTex(c, { color: true, repeatX: 4, repeatY: 4 });
}

function createStarChartEmissive(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRandom(4508);

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // Bathymetric rings & celestial sea-chart arcs
  for (const r of [60, 118, 178, 226, 240]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle =
      r === 240 ? "rgba(96, 232, 224, 0.78)" : "rgba(62, 198, 214, 0.38)";
    ctx.lineWidth = r === 240 ? 2.5 : 1.3;
    ctx.stroke();
  }

  // Radial meridian lines
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 60, cy + Math.sin(a) * 60);
    ctx.lineTo(cx + Math.cos(a) * 240, cy + Math.sin(a) * 240);
    ctx.strokeStyle = "rgba(62, 198, 214, 0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Glowing constellation chains
  const constellations: Array<Array<[number, number]>> = [
    [
      [140, 150],
      [182, 128],
      [226, 145],
      [256, 118],
      [294, 148],
    ],
    [
      [330, 210],
      [372, 250],
      [352, 312],
      [304, 344],
      [266, 305],
    ],
    [
      [124, 286],
      [164, 336],
      [212, 368],
      [176, 396],
    ],
  ];

  for (const chain of constellations) {
    ctx.beginPath();
    chain.forEach(([x, y], idx) => {
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "rgba(110, 245, 232, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    for (const [x, y] of chain) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 9);
      glow.addColorStop(0, "rgba(215, 255, 250, 1)");
      glow.addColorStop(0.4, "rgba(92, 238, 224, 0.65)");
      glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Scattered starfield dust
  for (let i = 0; i < 140; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 234;
    const sx = cx + Math.cos(a) * r;
    const sy = cy + Math.sin(a) * r;
    ctx.fillStyle = `rgba(145, 248, 242, ${0.25 + rand() * 0.7})`;
    ctx.beginPath();
    ctx.arc(sx, sy, 0.8 + rand() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTex(c, { color: true, repeatX: 1, repeatY: 1 });
}

function createGaugeFace(
  title: string,
  reading: string,
  unit: string,
  needleAngleDeg: number
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 124);
  bg.addColorStop(0, "#152531");
  bg.addColorStop(0.85, "#0b151e");
  bg.addColorStop(1, "#050a0f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.strokeStyle = "#d5aa5a";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Dial ticks
  for (let i = 0; i <= 24; i++) {
    const ang = ((135 + i * (270 / 24)) * Math.PI) / 180;
    const major = i % 4 === 0;
    const r0 = major ? 84 : 96;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * 107, cy + Math.sin(ang) * 107);
    ctx.strokeStyle = i >= 20 ? "#e2524c" : major ? "#f1d392" : "#7ca8b5";
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.stroke();
  }

  ctx.fillStyle = "#95cbd6";
  ctx.font = "600 16px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, cx, 78);

  ctx.fillStyle = "#f5d796";
  ctx.font = "bold 28px Georgia, serif";
  ctx.fillText(reading, cx, 178);

  ctx.fillStyle = "#8ab7c4";
  ctx.font = "600 14px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText(unit, cx, 200);

  // Brass needle
  const nRad = (needleAngleDeg * Math.PI) / 180;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(nRad) * 18, cy - Math.sin(nRad) * 18);
  ctx.lineTo(cx + Math.cos(nRad) * 86, cy + Math.sin(nRad) * 86);
  ctx.strokeStyle = "#f06449";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#d9af5d";
  ctx.fill();

  return configureTex(c, { color: true, repeatX: 1, repeatY: 1 });
}

function createPlaqueTexture(
  line1: string,
  line2: string,
  accent: string = "#f1cf84"
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  const grad = ctx.createLinearGradient(0, 0, 512, 160);
  grad.addColorStop(0, "#24190d");
  grad.addColorStop(0.5, "#362514");
  grad.addColorStop(1, "#1e140a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 160);

  ctx.strokeStyle = "#d3a451";
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 472, 120);

  // Corner rivets
  for (const [rx, ry] of [
    [32, 32],
    [480, 32],
    [32, 128],
    [480, 128],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#c99a4a";
    ctx.fill();
  }

  ctx.fillStyle = accent;
  ctx.font = "bold 36px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(line1, 256, 66);

  ctx.fillStyle = "#d7bf91";
  ctx.font = "600 22px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText(line2, 256, 110);

  return configureTex(c, { color: true, repeatX: 1, repeatY: 1 });
}

function createBlueprintTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 384);
  ctx.fillStyle = "#0e2a42";
  ctx.fillRect(0, 0, 512, 384);

  // Technical cyan grid
  ctx.strokeStyle = "rgba(116, 198, 232, 0.16)";
  ctx.lineWidth = 1;
  for (let x = 0; x < 512; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 384);
    ctx.stroke();
  }
  for (let y = 0; y < 384; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "#8cd8f0";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(18, 18, 476, 348);

  // Bathysphere schematic elevation
  const cx = 256;
  const cy = 178;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 68, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(140, 216, 240, 0.65)";
  ctx.stroke();

  // Viewport crosshairs & callout lines
  ctx.beginPath();
  ctx.moveTo(cx - 110, cy);
  ctx.lineTo(cx + 110, cy);
  ctx.moveTo(cx, cy - 110);
  ctx.lineTo(cx, cy + 110);
  ctx.strokeStyle = "rgba(140, 216, 240, 0.45)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Hull keel & stilts
  ctx.strokeStyle = "#a8e4f5";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx - 64, cy + 68);
  ctx.lineTo(cx - 94, cy + 118);
  ctx.lineTo(cx + 94, cy + 118);
  ctx.lineTo(cx + 64, cy + 68);
  ctx.stroke();

  ctx.fillStyle = "#c9effb";
  ctx.font = "bold 19px Georgia, serif";
  ctx.textAlign = "left";
  ctx.fillText("Suite 45 — Bathysphere Hull Section", 34, 48);
  ctx.font = "14px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = "#8dcce0";
  ctx.fillText("Anchor Depth: 3,842 m · Pressure Rating: 420 atm", 34, 344);

  return configureTex(c, { color: true, repeatX: 1, repeatY: 1 });
}

function createLedgerPageTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#efe3c8";
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = "#b89c72";
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, 236, 236);

  ctx.fillStyle = "#4b3019";
  ctx.font = "bold 18px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("Guest Registry", 128, 36);

  ctx.strokeStyle = "rgba(110, 82, 48, 0.35)";
  ctx.lineWidth = 1;
  for (let y = 58; y < 235; y += 18) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(232, y);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(52, 34, 18, 0.72)";
  ctx.font = "italic 12px Georgia, serif";
  ctx.textAlign = "left";
  ctx.fillText("Ada Lovelace · Suite 45", 28, 72);
  ctx.fillText("Jules Verne · Abyssal Wing", 28, 108);
  ctx.fillText("Sylvia Earle · Trench View", 28, 144);

  return configureTex(c, { color: true, repeatX: 1, repeatY: 1 });
}

function createCausticMap(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRandom(4509);

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);

  // Overlapping luminous underwater caustic ribbons
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 28; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 24 + rand() * 54;
    const ry = 16 + rand() * 44;
    const rot = rand() * Math.PI;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(68, 206, 224, ${0.18 + rand() * 0.2})`;
    ctx.lineWidth = 2.5 + rand() * 3.5;
    ctx.stroke();
    ctx.restore();
  }

  return configureTex(c, { color: true, repeatX: 2, repeatY: 2 });
}

function createTelegraphDialTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, 124);
  bg.addColorStop(0, "#124247");
  bg.addColorStop(0.78, "#0a2830");
  bg.addColorStop(1, "#05141a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.strokeStyle = "#d9af5d";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 80, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(92, 232, 240, 0.4)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Sector dividers
  const labels = ["Book", "Hold", "Waitlist", "Desk"];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 - Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26);
    ctx.lineTo(cx + Math.cos(a) * 112, cy + Math.sin(a) * 112);
    ctx.strokeStyle = "rgba(217, 175, 93, 0.5)";
    ctx.lineWidth = 1.8;
    ctx.stroke();

    const mid = a + Math.PI / 4;
    ctx.fillStyle = "#b8f7ff";
    ctx.font = "600 15px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      labels[i],
      cx + Math.cos(mid) * 62,
      cy + Math.sin(mid) * 62
    );
  }

  // Brass pointer hand
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + 58, cy - 42);
  ctx.strokeStyle = "#f2cf7e";
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fillStyle = "#e0b764";
  ctx.fill();

  return configureTex(c, { color: true, repeatX: 1, repeatY: 1 });
}

function createLeviathanTextures(): {
  skin: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const [cS, ctxS] = makeCanvas(512, 512);
  const [cE, ctxE] = makeCanvas(512, 512);
  const rand = seededRandom(4510);

  // Deep velvety midnight-abyssal whale hide
  const grad = ctxS.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#051424");
  grad.addColorStop(0.55, "#092338");
  grad.addColorStop(1, "#0e354d");
  ctxS.fillStyle = grad;
  ctxS.fillRect(0, 0, 512, 512);

  // Subtle organic whale hide mottling & ventral grooves
  for (let i = 0; i < 650; i++) {
    ctxS.fillStyle =
      rand() > 0.5
        ? `rgba(22, 74, 108, ${0.06 + rand() * 0.08})`
        : `rgba(2, 9, 18, ${0.08 + rand() * 0.1})`;
    ctxS.beginPath();
    ctxS.ellipse(
      rand() * 512,
      rand() * 512,
      8 + rand() * 26,
      3 + rand() * 8,
      0,
      0,
      Math.PI * 2
    );
    ctxS.fill();
  }

  // Emissive bioluminescent constellation rib-veins & starfield spots
  ctxE.fillStyle = "#000000";
  ctxE.fillRect(0, 0, 512, 512);

  // Flowing lateral aqua bio-ribbons
  for (let r = 0; r < 5; r++) {
    const baseY = 120 + r * 62;
    ctxE.beginPath();
    ctxE.moveTo(0, baseY);
    for (let x = 0; x <= 512; x += 24) {
      ctxE.lineTo(x, baseY + Math.sin(x * 0.03 + r * 1.4) * 14);
    }
    ctxE.strokeStyle =
      r === 2 ? "rgba(110, 248, 255, 0.72)" : "rgba(44, 206, 232, 0.36)";
    ctxE.lineWidth = r === 2 ? 3.5 : 1.8;
    ctxE.stroke();
  }

  // Shimmering constellation photophore dots
  for (let i = 0; i < 220; i++) {
    const x = rand() * 512;
    const y = 70 + rand() * 370;
    const rad = 1.8 + rand() * 4.5;
    const isGold = rand() > 0.76;
    const g = ctxE.createRadialGradient(x, y, 0, x, y, rad * 2.2);
    g.addColorStop(0, isGold ? "rgba(255, 226, 138, 0.95)" : "rgba(145, 252, 255, 0.95)");
    g.addColorStop(0.5, isGold ? "rgba(240, 178, 72, 0.35)" : "rgba(42, 224, 245, 0.35)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctxE.fillStyle = g;
    ctxE.beginPath();
    ctxE.arc(x, y, rad * 2.2, 0, Math.PI * 2);
    ctxE.fill();
  }

  return {
    skin: configureTex(cS, { color: true, repeatX: 1, repeatY: 1 }),
    emissive: configureTex(cE, { color: true, repeatX: 1, repeatY: 1 }),
  };
}

export function createRoomTextures(): RoomTextures {
  const teak = createTeakTextures();
  const floor = createFloorTextures();
  const brass = createBrassTextures();
  const steel = createSteelTextures();
  const velvet = createVelvetTextures();
  const rugAlbedo = createRugTexture();
  const linenAlbedo = createLinenTexture();
  const starChartEmissive = createStarChartEmissive();
  const depthGaugeFace = createGaugeFace("Depth", "3,842", "meters", 295);
  const pressureGaugeFace = createGaugeFace("Hull Load", "385", "atm", 252);
  const plaqueRedButton = createPlaqueTexture(
    "Deep Resonator",
    "Do Not Press",
    "#ff8c7a"
  );
  const plaqueLightSwitch = createPlaqueTexture(
    "Cabin Lights",
    "Amber / Abyssal",
    "#f2d287"
  );
  const plaqueDoor45 = createPlaqueTexture(
    "Suite 45",
    "Bathysphere Observatory",
    "#f4d58d"
  );
  const blueprintChart = createBlueprintTexture();
  const ledgerPage = createLedgerPageTexture();
  const causticMap = createCausticMap();
  const telegraphDial = createTelegraphDialTexture();
  const leviathan = createLeviathanTextures();

  const all = [
    teak.albedo,
    teak.bump,
    floor.albedo,
    floor.roughness,
    brass.albedo,
    brass.bump,
    steel.albedo,
    steel.bump,
    velvet.crimson,
    velvet.emerald,
    velvet.bump,
    rugAlbedo,
    linenAlbedo,
    starChartEmissive,
    depthGaugeFace,
    pressureGaugeFace,
    plaqueRedButton,
    plaqueLightSwitch,
    plaqueDoor45,
    blueprintChart,
    ledgerPage,
    causticMap,
    telegraphDial,
    leviathan.skin,
    leviathan.emissive,
  ];

  return {
    teakAlbedo: teak.albedo,
    teakBump: teak.bump,
    floorAlbedo: floor.albedo,
    floorRoughness: floor.roughness,
    brassAlbedo: brass.albedo,
    brassBump: brass.bump,
    steelAlbedo: steel.albedo,
    steelBump: steel.bump,
    velvetCrimsonAlbedo: velvet.crimson,
    velvetEmeraldAlbedo: velvet.emerald,
    velvetBump: velvet.bump,
    rugAlbedo,
    linenAlbedo,
    starChartEmissive,
    depthGaugeFace,
    pressureGaugeFace,
    plaqueRedButton,
    plaqueLightSwitch,
    plaqueDoor45,
    blueprintChart,
    ledgerPage,
    causticMap,
    telegraphDial,
    leviathanSkin: leviathan.skin,
    leviathanEmissive: leviathan.emissive,
    dispose: () => {
      for (const tex of all) {
        tex.dispose();
      }
    },
  };
}

/**
 * Generates a rich procedural PMREM environment texture with warm cabin amber reflections
 * on three sides and cool luminous abyssal teal reflections from the panoramic viewport,
 * making brushed brass, lacquered wood, and dome glass gleam realistically.
 */
export function createProceduralEnvMap(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1622);

  // Warm overhead cabin ring glow
  const topLight = new THREE.Mesh(
    new THREE.RingGeometry(1.2, 3.2, 32),
    new THREE.MeshBasicMaterial({
      color: 0xffc676,
      side: THREE.DoubleSide,
    })
  );
  topLight.position.set(0, 5, 0);
  topLight.rotation.x = Math.PI / 2;
  envScene.add(topLight);

  // Cool luminous ocean window glow at -Z
  const oceanGlow = new THREE.Mesh(
    new THREE.CircleGeometry(4.2, 32),
    new THREE.MeshBasicMaterial({
      color: 0x26b4cf,
      side: THREE.DoubleSide,
    })
  );
  oceanGlow.position.set(0, 0.5, -6);
  envScene.add(oceanGlow);

  // Warm amber sconces on +/-X and +Z
  const sconceMat = new THREE.MeshBasicMaterial({ color: 0xffa84c });
  for (const [x, y, z] of [
    [-6, 1.5, 0],
    [6, 1.5, 0],
    [0, 1.5, 6],
    [-4, 2.2, 3],
    [4, 2.2, 3],
  ]) {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 12), sconceMat);
    orb.position.set(x, y, z);
    envScene.add(orb);
  }

  // Deep warm floor bounce
  const floorPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({
      color: 0x2e1a10,
      side: THREE.DoubleSide,
    })
  );
  floorPanel.position.set(0, -5, 0);
  floorPanel.rotation.x = Math.PI / 2;
  envScene.add(floorPanel);

  const rt = pmrem.fromScene(envScene, 0.04);

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  pmrem.dispose();

  return rt.texture;
}
