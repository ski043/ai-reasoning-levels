import * as THREE from "three";

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function makeRepeatTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean = true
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

/** Deterministic PRNG so procedural textures look consistent and artisanal */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SuiteTextures {
  parquetMap: THREE.CanvasTexture;
  parquetBump: THREE.CanvasTexture;
  wallpaperMap: THREE.CanvasTexture;
  walnutMap: THREE.CanvasTexture;
  rugMap: THREE.CanvasTexture;
  marbleDarkMap: THREE.CanvasTexture;
  marbleCreamMap: THREE.CanvasTexture;
  ceilingStarsMap: THREE.CanvasTexture;
  balconyStoneMap: THREE.CanvasTexture;
  balconyStoneBump: THREE.CanvasTexture;
  starChartMap: THREE.CanvasTexture;
  vinylMap: THREE.CanvasTexture;
  buildingWindowsMaps: THREE.CanvasTexture[];
  clockTexture: THREE.CanvasTexture;
  updateClockCanvas: (text: string, isMidnight: boolean) => void;
  dispose: () => void;
}

export function createSuiteTextures(): SuiteTextures {
  const all: THREE.Texture[] = [];

  // 1. Herringbone walnut parquet floor (color + bump)
  const [pCanvas, pCtx] = createCanvas(512, 512);
  const [pbCanvas, pbCtx] = createCanvas(512, 512);
  const rand = mulberry32(5712);

  pCtx.fillStyle = "#2b1a10";
  pCtx.fillRect(0, 0, 512, 512);
  pbCtx.fillStyle = "#181818";
  pbCtx.fillRect(0, 0, 512, 512);

  const plankW = 32;
  const plankH = 128;
  for (let row = -2; row < 10; row++) {
    for (let col = -2; col < 18; col++) {
      const isA = (col + row) % 2 === 0;
      const x = col * plankW;
      const y = row * (plankH / 2) + (col % 2 === 0 ? 0 : plankW);
      const tone = rand();
      const r = Math.round(76 + tone * 34);
      const g = Math.round(45 + tone * 21);
      const b = Math.round(26 + tone * 13);

      pCtx.save();
      pCtx.translate(x, y);
      pCtx.rotate(isA ? Math.PI / 4 : -Math.PI / 4);

      pCtx.fillStyle = `rgb(${r},${g},${b})`;
      pCtx.fillRect(1, 1, plankW - 2, plankH - 2);

      // Subtle wood grain lines
      for (let gIdx = 0; gIdx < 7; gIdx++) {
        const gx = 3 + rand() * (plankW - 6);
        pCtx.strokeStyle =
          rand() > 0.5 ? "rgba(32,16,8,0.28)" : "rgba(150,104,64,0.16)";
        pCtx.lineWidth = 1;
        pCtx.beginPath();
        pCtx.moveTo(gx, 2);
        pCtx.lineTo(gx + (rand() - 0.5) * 3, plankH - 2);
        pCtx.stroke();
      }
      pCtx.restore();

      pbCtx.save();
      pbCtx.translate(x, y);
      pbCtx.rotate(isA ? Math.PI / 4 : -Math.PI / 4);
      const bv = Math.round(165 + tone * 55);
      pbCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      pbCtx.fillRect(1.5, 1.5, plankW - 3, plankH - 3);
      pbCtx.restore();
    }
  }
  const parquetMap = makeRepeatTexture(pCanvas, 5, 4.5, true);
  const parquetBump = makeRepeatTexture(pbCanvas, 5, 4.5, false);
  all.push(parquetMap, parquetBump);

  // 2. Art Deco midnight navy & subtle gold fan wallpaper
  const [wCanvas, wCtx] = createCanvas(512, 512);
  const wGrad = wCtx.createLinearGradient(0, 0, 0, 512);
  wGrad.addColorStop(0, "#101829");
  wGrad.addColorStop(1, "#162136");
  wCtx.fillStyle = wGrad;
  wCtx.fillRect(0, 0, 512, 512);

  // Subtle silk textile weave
  wCtx.strokeStyle = "rgba(255,255,255,0.025)";
  wCtx.lineWidth = 1;
  for (let y = 0; y < 512; y += 4) {
    wCtx.beginPath();
    wCtx.moveTo(0, y);
    wCtx.lineTo(512, y);
    wCtx.stroke();
  }

  // Art Deco scalloped gold fan arches
  wCtx.strokeStyle = "rgba(214, 174, 98, 0.30)";
  wCtx.lineWidth = 1.4;
  const fanR = 64;
  for (let row = 0; row <= 8; row++) {
    for (let col = -1; col <= 8; col++) {
      const cx = col * fanR * 2 + (row % 2 === 0 ? 0 : fanR);
      const cy = row * fanR;
      for (let ring = 1; ring <= 4; ring++) {
        wCtx.beginPath();
        wCtx.arc(cx, cy, (fanR * ring) / 4, Math.PI, 0, false);
        wCtx.stroke();
      }
      // Radiating lines inside fan
      for (let a = 1; a <= 5; a++) {
        const ang = Math.PI + (a * Math.PI) / 6;
        wCtx.beginPath();
        wCtx.moveTo(cx, cy);
        wCtx.lineTo(cx + Math.cos(ang) * fanR, cy + Math.sin(ang) * fanR);
        wCtx.stroke();
      }
    }
  }
  const wallpaperMap = makeRepeatTexture(wCanvas, 4, 2, true);
  all.push(wallpaperMap);

  // 3. Rich dark walnut paneling texture
  const [wnCanvas, wnCtx] = createCanvas(512, 512);
  wnCtx.fillStyle = "#341e12";
  wnCtx.fillRect(0, 0, 512, 512);
  const randW = mulberry32(8831);
  for (let i = 0; i < 240; i++) {
    const x = randW() * 512;
    const width = 1 + randW() * 4;
    wnCtx.fillStyle =
      randW() > 0.5 ? "rgba(22,10,5,0.22)" : "rgba(116,74,42,0.14)";
    wnCtx.fillRect(x, 0, width, 512);
  }
  const walnutMap = makeRepeatTexture(wnCanvas, 2, 2, true);
  all.push(walnutMap);

  // 4. Art Deco Midnight & Gold Rug
  const [rCanvas, rCtx] = createCanvas(1024, 768);
  rCtx.fillStyle = "#192238";
  rCtx.fillRect(0, 0, 1024, 768);

  // Woven carpet pile grain
  const randR = mulberry32(991);
  for (let i = 0; i < 16000; i++) {
    const x = randR() * 1024;
    const y = randR() * 768;
    rCtx.fillStyle =
      randR() > 0.5 ? "rgba(255,240,210,0.035)" : "rgba(8,10,20,0.08)";
    rCtx.fillRect(x, y, 2, 2);
  }

  // Deep burgundy inner border & antique gold Art Deco frame lines
  rCtx.strokeStyle = "#5f1d28";
  rCtx.lineWidth = 42;
  rCtx.strokeRect(58, 58, 1024 - 116, 768 - 116);

  rCtx.strokeStyle = "#cfa55a";
  rCtx.lineWidth = 6;
  rCtx.strokeRect(32, 32, 1024 - 64, 768 - 64);
  rCtx.strokeRect(86, 86, 1024 - 172, 768 - 172);
  rCtx.lineWidth = 3;
  rCtx.strokeRect(102, 102, 1024 - 204, 768 - 204);

  // Corner Art Deco geometric stepped motifs
  const corners = [
    [102, 102, 1, 1],
    [922, 102, -1, 1],
    [102, 666, 1, -1],
    [922, 666, -1, -1],
  ];
  rCtx.strokeStyle = "#d9b46c";
  rCtx.lineWidth = 4;
  for (const [cx, cy, sx, sy] of corners) {
    rCtx.beginPath();
    rCtx.moveTo(cx, cy + sy * 88);
    rCtx.lineTo(cx + sx * 44, cy + sy * 88);
    rCtx.lineTo(cx + sx * 44, cy + sy * 44);
    rCtx.lineTo(cx + sx * 88, cy + sy * 44);
    rCtx.lineTo(cx + sx * 88, cy);
    rCtx.stroke();
  }

  // Central starburst compass medallion
  rCtx.save();
  rCtx.translate(512, 384);
  for (let i = 0; i < 16; i++) {
    const ang = (i * Math.PI) / 8;
    const len = i % 2 === 0 ? 155 : 95;
    rCtx.strokeStyle = i % 2 === 0 ? "#d9b46c" : "rgba(217,180,108,0.5)";
    rCtx.lineWidth = i % 2 === 0 ? 3.5 : 2;
    rCtx.beginPath();
    rCtx.moveTo(0, 0);
    rCtx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
    rCtx.stroke();
  }
  rCtx.strokeStyle = "#d9b46c";
  rCtx.lineWidth = 4;
  rCtx.beginPath();
  rCtx.arc(0, 0, 56, 0, Math.PI * 2);
  rCtx.stroke();
  rCtx.fillStyle = "#5f1d28";
  rCtx.beginPath();
  rCtx.arc(0, 0, 42, 0, Math.PI * 2);
  rCtx.fill();
  rCtx.fillStyle = "#e6c782";
  rCtx.beginPath();
  rCtx.arc(0, 0, 12, 0, Math.PI * 2);
  rCtx.fill();
  rCtx.restore();

  const rugMap = makeRepeatTexture(rCanvas, 1, 1, true);
  all.push(rugMap);

  // 5. Nero Marquina dark marble with golden veins (fireplace surround)
  const [mdCanvas, mdCtx] = createCanvas(512, 512);
  mdCtx.fillStyle = "#16171d";
  mdCtx.fillRect(0, 0, 512, 512);
  const randM = mulberry32(441);
  for (let v = 0; v < 28; v++) {
    mdCtx.beginPath();
    let vx = randM() * 512;
    let vy = randM() * 512;
    mdCtx.moveTo(vx, vy);
    const goldVein = v % 3 === 0;
    mdCtx.strokeStyle = goldVein
      ? `rgba(218, 178, 102, ${0.14 + randM() * 0.2})`
      : `rgba(235, 232, 224, ${0.08 + randM() * 0.14})`;
    mdCtx.lineWidth = 0.7 + randM() * 2.2;
    for (let s = 0; s < 14; s++) {
      vx += (randM() - 0.35) * 48;
      vy += (randM() - 0.25) * 46;
      mdCtx.lineTo(vx, vy);
    }
    mdCtx.stroke();
  }
  const marbleDarkMap = makeRepeatTexture(mdCanvas, 2, 2, true);
  all.push(marbleDarkMap);

  // 6. Calacatta cream marble (coffee table & bistro table)
  const [mcCanvas, mcCtx] = createCanvas(512, 512);
  mcCtx.fillStyle = "#ece5d8";
  mcCtx.fillRect(0, 0, 512, 512);
  for (let v = 0; v < 24; v++) {
    mcCtx.beginPath();
    let vx = randM() * 512;
    let vy = randM() * 512;
    mcCtx.moveTo(vx, vy);
    mcCtx.strokeStyle =
      v % 4 === 0 ? "rgba(182,148,88,0.22)" : "rgba(128,122,115,0.2)";
    mcCtx.lineWidth = 1 + randM() * 3;
    for (let s = 0; s < 12; s++) {
      vx += (randM() - 0.35) * 52;
      vy += (randM() - 0.3) * 48;
      mcCtx.lineTo(vx, vy);
    }
    mcCtx.stroke();
  }
  const marbleCreamMap = makeRepeatTexture(mcCanvas, 1, 1, true);
  all.push(marbleCreamMap);

  // 7. Luminescent Celestial Ceiling Constellation Map
  const [csCanvas, csCtx] = createCanvas(1024, 1024);
  csCtx.fillStyle = "#080d1a";
  csCtx.fillRect(0, 0, 1024, 1024);

  // Subtle celestial rings
  csCtx.strokeStyle = "rgba(218, 182, 110, 0.26)";
  csCtx.lineWidth = 2;
  for (const rad of [180, 320, 440]) {
    csCtx.beginPath();
    csCtx.arc(512, 512, rad, 0, Math.PI * 2);
    csCtx.stroke();
  }

  // Constellation clusters
  const constellations: Array<Array<[number, number]>> = [
    [
      [250, 260],
      [310, 230],
      [370, 275],
      [415, 240],
      [455, 290],
    ],
    [
      [620, 220],
      [690, 260],
      [740, 210],
      [790, 280],
      [715, 330],
    ],
    [
      [220, 680],
      [295, 640],
      [350, 700],
      [425, 670],
      [385, 760],
      [270, 745],
    ],
    [
      [620, 650],
      [680, 610],
      [755, 655],
      [810, 620],
      [775, 735],
    ],
  ];

  for (const chain of constellations) {
    csCtx.strokeStyle = "rgba(235, 200, 128, 0.42)";
    csCtx.lineWidth = 1.6;
    csCtx.beginPath();
    chain.forEach(([x, y], idx) => {
      if (idx === 0) csCtx.moveTo(x, y);
      else csCtx.lineTo(x, y);
    });
    csCtx.stroke();

    for (const [x, y] of chain) {
      const gr = csCtx.createRadialGradient(x, y, 0, x, y, 14);
      gr.addColorStop(0, "rgba(255, 242, 200, 1)");
      gr.addColorStop(0.35, "rgba(240, 202, 120, 0.65)");
      gr.addColorStop(1, "rgba(240, 202, 120, 0)");
      csCtx.fillStyle = gr;
      csCtx.beginPath();
      csCtx.arc(x, y, 14, 0, Math.PI * 2);
      csCtx.fill();
    }
  }

  // Scattered pinpoint stars
  const randS = mulberry32(2027);
  for (let i = 0; i < 360; i++) {
    const sx = randS() * 1024;
    const sy = randS() * 1024;
    const r = 0.7 + randS() * 2.2;
    const alpha = 0.35 + randS() * 0.65;
    csCtx.fillStyle = `rgba(255, 244, 215, ${alpha})`;
    csCtx.beginPath();
    csCtx.arc(sx, sy, r, 0, Math.PI * 2);
    csCtx.fill();
  }
  const ceilingStarsMap = makeRepeatTexture(csCanvas, 1, 1, true);
  all.push(ceilingStarsMap);

  // 8. Balcony frost-kissed travertine stone pavers
  const [bsCanvas, bsCtx] = createCanvas(512, 512);
  const [bsbCanvas, bsbCtx] = createCanvas(512, 512);
  bsCtx.fillStyle = "#2b303a";
  bsCtx.fillRect(0, 0, 512, 512);
  bsbCtx.fillStyle = "#202020";
  bsbCtx.fillRect(0, 0, 512, 512);

  const randB = mulberry32(733);
  const tile = 128;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const tx = c * tile + (r % 2 === 0 ? 0 : 0);
      const ty = r * tile;
      const shade = 74 + Math.round(randB() * 24);
      bsCtx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 12})`;
      bsCtx.fillRect(tx + 3, ty + 3, tile - 6, tile - 6);

      // Subtle snow frost flecks
      for (let f = 0; f < 30; f++) {
        bsCtx.fillStyle = `rgba(220, 232, 248, ${randB() * 0.14})`;
        bsCtx.fillRect(
          tx + 4 + randB() * (tile - 8),
          ty + 4 + randB() * (tile - 8),
          3 + randB() * 6,
          2 + randB() * 4
        );
      }

      const bVal = 175 + Math.round(randB() * 40);
      bsbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bsbCtx.fillRect(tx + 3, ty + 3, tile - 6, tile - 6);
    }
  }
  const balconyStoneMap = makeRepeatTexture(bsCanvas, 4, 2, true);
  const balconyStoneBump = makeRepeatTexture(bsbCanvas, 4, 2, false);
  all.push(balconyStoneMap, balconyStoneBump);

  // 9. Framed Celestial Star Chart Artwork
  const [scCanvas, scCtx] = createCanvas(512, 640);
  scCtx.fillStyle = "#0e1526";
  scCtx.fillRect(0, 0, 512, 640);
  scCtx.strokeStyle = "#d4ad64";
  scCtx.lineWidth = 4;
  scCtx.strokeRect(24, 24, 464, 592);
  scCtx.lineWidth = 1.5;
  scCtx.strokeRect(36, 36, 440, 568);

  // Planisphere circles
  scCtx.save();
  scCtx.translate(256, 300);
  for (const r of [185, 165, 120, 68]) {
    scCtx.strokeStyle = "rgba(222, 185, 112, 0.55)";
    scCtx.lineWidth = r === 185 ? 2.5 : 1.2;
    scCtx.beginPath();
    scCtx.arc(0, 0, r, 0, Math.PI * 2);
    scCtx.stroke();
  }
  // Degree ticks
  for (let a = 0; a < 36; a++) {
    const rad = (a * Math.PI * 2) / 36;
    scCtx.beginPath();
    scCtx.moveTo(Math.cos(rad) * 165, Math.sin(rad) * 165);
    scCtx.lineTo(Math.cos(rad) * 185, Math.sin(rad) * 185);
    scCtx.stroke();
  }
  // Golden orbit ellipses
  scCtx.strokeStyle = "rgba(235, 200, 128, 0.45)";
  scCtx.beginPath();
  scCtx.ellipse(0, 0, 155, 68, Math.PI / 5, 0, Math.PI * 2);
  scCtx.stroke();
  scCtx.beginPath();
  scCtx.ellipse(0, 0, 155, 68, -Math.PI / 5, 0, Math.PI * 2);
  scCtx.stroke();
  // Radiant midnight star in center
  for (let i = 0; i < 8; i++) {
    const rad = (i * Math.PI) / 4;
    const len = i % 2 === 0 ? 46 : 26;
    scCtx.strokeStyle = "#f2d68d";
    scCtx.lineWidth = 2.5;
    scCtx.beginPath();
    scCtx.moveTo(0, 0);
    scCtx.lineTo(Math.cos(rad) * len, Math.sin(rad) * len);
    scCtx.stroke();
  }
  // Stars
  const randArt = mulberry32(57);
  for (let i = 0; i < 85; i++) {
    const ang = randArt() * Math.PI * 2;
    const dist = Math.sqrt(randArt()) * 160;
    scCtx.fillStyle = "#fff1cc";
    scCtx.beginPath();
    scCtx.arc(
      Math.cos(ang) * dist,
      Math.sin(ang) * dist,
      1 + randArt() * 2.2,
      0,
      Math.PI * 2
    );
    scCtx.fill();
  }
  scCtx.restore();

  scCtx.fillStyle = "#d9b46c";
  scCtx.font = "italic 22px Georgia, serif";
  scCtx.textAlign = "center";
  scCtx.fillText("L'Étoile de Minuit · Suite 57", 256, 548);
  scCtx.font = "13px Georgia, serif";
  scCtx.fillStyle = "rgba(217,180,108,0.7)";
  scCtx.fillText("31 Décembre · 23h59", 256, 574);

  const starChartMap = makeRepeatTexture(scCanvas, 1, 1, true);
  all.push(starChartMap);

  // 10. Vinyl record grooves texture
  const [vCanvas, vCtx] = createCanvas(512, 512);
  vCtx.fillStyle = "#0b0b0e";
  vCtx.fillRect(0, 0, 512, 512);
  for (let r = 88; r < 248; r += 3) {
    vCtx.strokeStyle =
      r % 9 === 0 ? "rgba(255,255,255,0.09)" : "rgba(255,255,255,0.035)";
    vCtx.lineWidth = 1;
    vCtx.beginPath();
    vCtx.arc(256, 256, r, 0, Math.PI * 2);
    vCtx.stroke();
  }
  // Crimson & gold center label
  vCtx.fillStyle = "#8a1f2b";
  vCtx.beginPath();
  vCtx.arc(256, 256, 82, 0, Math.PI * 2);
  vCtx.fill();
  vCtx.strokeStyle = "#e0b869";
  vCtx.lineWidth = 4;
  vCtx.beginPath();
  vCtx.arc(256, 256, 72, 0, Math.PI * 2);
  vCtx.stroke();
  vCtx.fillStyle = "#f2d68d";
  vCtx.font = "bold 16px Georgia, serif";
  vCtx.textAlign = "center";
  vCtx.fillText("SUITE 57", 256, 224);
  vCtx.font = "12px Georgia, serif";
  vCtx.fillText("Midnight Jazz", 256, 296);
  vCtx.fillStyle = "#0d0d10";
  vCtx.beginPath();
  vCtx.arc(256, 256, 10, 0, Math.PI * 2);
  vCtx.fill();
  const vinylMap = makeRepeatTexture(vCanvas, 1, 1, true);
  all.push(vinylMap);

  // 11. Skyscraper illuminated window textures (3 varied palettes)
  const buildingWindowsMaps: THREE.CanvasTexture[] = [];
  for (let variant = 0; variant < 3; variant++) {
    const [bCanvas, bCtx] = createCanvas(256, 512);
    const randWin = mulberry32(3100 + variant * 777);
    bCtx.fillStyle = variant === 1 ? "#0b1120" : "#0e1422";
    bCtx.fillRect(0, 0, 256, 512);

    const cols = 8 + variant * 2;
    const rows = 26 + variant * 4;
    const cellW = 256 / cols;
    const cellH = 512 / rows;

    for (let r = 1; r < rows - 1; r++) {
      const floorLitBias = randWin() * 0.45 + 0.25;
      for (let c = 0; c < cols; c++) {
        if (randWin() < floorLitBias) {
          const palettePick = randWin();
          let color = "#ffdf9e";
          if (palettePick < 0.45) color = "#ffd98c";
          else if (palettePick < 0.72) color = "#fff0cc";
          else if (palettePick < 0.88) color = "#f4b96a";
          else color = "#a9d4ff";

          const brightness = 0.45 + randWin() * 0.55;
          bCtx.fillStyle = color;
          bCtx.globalAlpha = brightness;
          bCtx.fillRect(
            c * cellW + cellW * 0.22,
            r * cellH + cellH * 0.24,
            cellW * 0.56,
            cellH * 0.54
          );
        }
      }
    }
    bCtx.globalAlpha = 1;
    const bTex = makeRepeatTexture(bCanvas, 1, 1, true);
    buildingWindowsMaps.push(bTex);
    all.push(bTex);
  }

  // 12. Dynamic Art Deco Wall Countdown Clock canvas texture
  const [ckCanvas, ckCtx] = createCanvas(512, 220);
  const clockTexture = new THREE.CanvasTexture(ckCanvas);
  clockTexture.colorSpace = THREE.SRGBColorSpace;
  all.push(clockTexture);

  const updateClockCanvas = (text: string, isMidnight: boolean) => {
    ckCtx.fillStyle = "#0b0e17";
    ckCtx.fillRect(0, 0, 512, 220);

    // Ornate brass Deco inner border
    ckCtx.strokeStyle = isMidnight ? "#ffe08c" : "#cfa358";
    ckCtx.lineWidth = 6;
    ckCtx.strokeRect(12, 12, 488, 196);
    ckCtx.lineWidth = 2;
    ckCtx.strokeRect(22, 22, 468, 176);

    // Subtle radial warmth behind digits
    const glow = ckCtx.createRadialGradient(256, 118, 12, 256, 118, 220);
    glow.addColorStop(
      0,
      isMidnight ? "rgba(255, 215, 110, 0.34)" : "rgba(232, 175, 86, 0.16)"
    );
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ckCtx.fillStyle = glow;
    ckCtx.fillRect(24, 24, 464, 172);

    ckCtx.fillStyle = isMidnight ? "#ffea9f" : "#d8b46e";
    ckCtx.font = "italic 22px Georgia, serif";
    ckCtx.textAlign = "center";
    ckCtx.fillText(
      isMidnight ? "Happy New Year" : "New Year's Eve",
      256,
      58
    );

    ckCtx.fillStyle = isMidnight ? "#fff7d1" : "#ffdf9a";
    ckCtx.font = "bold 82px Georgia, 'Times New Roman', serif";
    ckCtx.fillText(text, 256, 154);

    clockTexture.needsUpdate = true;
  };
  updateClockCanvas("23:59:47", false);

  return {
    parquetMap,
    parquetBump,
    wallpaperMap,
    walnutMap,
    rugMap,
    marbleDarkMap,
    marbleCreamMap,
    ceilingStarsMap,
    balconyStoneMap,
    balconyStoneBump,
    starChartMap,
    vinylMap,
    buildingWindowsMaps,
    clockTexture,
    updateClockCanvas,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
