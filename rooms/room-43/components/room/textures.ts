import * as THREE from "three";

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

export function createWalnutTexture(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [canvas, ctx] = makeCanvas(512, 512);
  const [bCanvas, bCtx] = makeCanvas(512, 512);

  ctx.fillStyle = "#3a2417";
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, 512, 512);

  const plankRows = 8;
  const plankH = 512 / plankRows;

  for (let row = 0; row < plankRows; row++) {
    const y = row * plankH;
    const offset = (row % 2) * 128;
    for (let col = -1; col < 3; col++) {
      const x = col * 256 + offset;
      const shade = ((row * 17 + col * 31) % 15) - 7;
      ctx.fillStyle = `rgb(${58 + shade}, ${36 + Math.round(shade * 0.6)}, ${22 + Math.round(shade * 0.4)})`;
      ctx.fillRect(x + 2, y + 2, 252, plankH - 4);

      // Wood grain streaks
      for (let g = 0; g < 18; g++) {
        const gy = y + 3 + ((g * 3.7 + row * 5) % (plankH - 6));
        ctx.strokeStyle = g % 2 === 0 ? "rgba(25, 14, 8, 0.25)" : "rgba(110, 72, 42, 0.16)";
        ctx.lineWidth = 1 + (g % 2);
        ctx.beginPath();
        ctx.moveTo(x + 2, gy);
        ctx.bezierCurveTo(x + 85, gy + Math.sin(g) * 2.5, x + 170, gy - Math.cos(g) * 2.5, x + 254, gy);
        ctx.stroke();

        bCtx.strokeStyle = g % 2 === 0 ? "rgba(95,95,95,0.4)" : "rgba(155,155,155,0.35)";
        bCtx.lineWidth = 1;
        bCtx.beginPath();
        bCtx.moveTo(x + 2, gy);
        bCtx.lineTo(x + 254, gy);
        bCtx.stroke();
      }

      // Plank bevel seam
      ctx.strokeStyle = "#1a0f08";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x + 1, y + 1, 254, plankH - 2);

      bCtx.strokeStyle = "#202020";
      bCtx.lineWidth = 3;
      bCtx.strokeRect(x + 1, y + 1, 254, plankH - 2);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 4);

  return { map, bumpMap };
}

export function createRivetedHullTexture(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [canvas, ctx] = makeCanvas(512, 512);
  const [bCanvas, bCtx] = makeCanvas(512, 512);

  // Deep oceanic gunmetal slate
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, "#18242e");
  grad.addColorStop(0.5, "#1f2e3a");
  grad.addColorStop(1, "#142029");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  bCtx.fillStyle = "#787878";
  bCtx.fillRect(0, 0, 512, 512);

  // Subtle brushed metal noise
  for (let i = 0; i < 600; i++) {
    const x = (i * 97) % 512;
    const y = (i * 53) % 512;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.04)";
    ctx.fillRect(x, y, 24, 2);
  }

  // Panel seams
  ctx.strokeStyle = "#0b1218";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 252);
  ctx.strokeRect(258, 2, 252, 252);
  ctx.strokeRect(2, 258, 252, 252);
  ctx.strokeRect(258, 258, 252, 252);

  bCtx.strokeStyle = "#222222";
  bCtx.lineWidth = 5;
  bCtx.strokeRect(2, 2, 252, 252);
  bCtx.strokeRect(258, 2, 252, 252);
  bCtx.strokeRect(2, 258, 252, 252);
  bCtx.strokeRect(258, 258, 252, 252);

  // Rivets along panel borders
  const drawRivet = (rx: number, ry: number) => {
    ctx.fillStyle = "#2c3f4e";
    ctx.beginPath();
    ctx.arc(rx, ry, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.arc(rx - 1.2, ry - 1.2, 1.8, 0, Math.PI * 2);
    ctx.fill();

    bCtx.fillStyle = "#eaeaea";
    bCtx.beginPath();
    bCtx.arc(rx, ry, 4.2, 0, Math.PI * 2);
    bCtx.fill();
  };

  const panels = [
    [0, 0],
    [256, 0],
    [0, 256],
    [256, 256],
  ];
  for (const [px, py] of panels) {
    for (let k = 20; k <= 236; k += 36) {
      drawRivet(px + k, py + 16);
      drawRivet(px + k, py + 240);
      drawRivet(px + 16, py + k);
      drawRivet(px + 240, py + k);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 2);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(5, 2);

  return { map, bumpMap };
}

export function createBrushedBrassTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, "#c89d4c");
  grad.addColorStop(0.5, "#dfc078");
  grad.addColorStop(1, "#a97e32");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 420; i++) {
    const y = (i * 19) % 256;
    ctx.strokeStyle = i % 2 === 0 ? "rgba(255,245,210,0.08)" : "rgba(70,45,10,0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + ((i % 3) - 1));
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRugTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const cx = 256;
  const cy = 256;

  ctx.fillStyle = "#102133";
  ctx.fillRect(0, 0, 512, 512);

  // Outer brass-gold border rings
  const ring = (r: number, color: string, w: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  };

  ring(240, "#c79e4f", 10);
  ring(222, "#1c3852", 16);
  ring(208, "#b0893f", 4);
  ring(148, "rgba(199, 158, 79, 0.55)", 3);
  ring(64, "#c79e4f", 4);

  // Art Deco compass rays
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const inner = i % 2 === 0 ? 68 : 112;
    const outer = i % 2 === 0 ? 204 : 184;
    ctx.strokeStyle = i % 2 === 0 ? "#c79e4f" : "rgba(199, 158, 79, 0.45)";
    ctx.lineWidth = i % 2 === 0 ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.stroke();
  }

  // Center 8-point compass star
  ctx.fillStyle = "#d4ad5c";
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 2 === 0 ? 54 : 20;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Subtle woven noise
  for (let i = 0; i < 1500; i++) {
    const x = (i * 73) % 512;
    const y = (i * 131) % 512;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.05)";
    ctx.fillRect(x, y, 3, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGaugeTexture(label: string, value: string, needleAngle: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  const bg = ctx.createRadialGradient(cx, cy, 12, cx, cy, 120);
  bg.addColorStop(0, "#fff4d6");
  bg.addColorStop(0.82, "#d8c290");
  bg.addColorStop(1, "#8f7545");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#3a2a12";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 110, 0, Math.PI * 2);
  ctx.stroke();

  // Ticks
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * 0.75 + (i / 24) * Math.PI * 1.5;
    const major = i % 4 === 0;
    const r0 = major ? 86 : 96;
    const r1 = 108;
    ctx.strokeStyle = i > 19 ? "#a82424" : "#251a0a";
    ctx.lineWidth = major ? 3.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = "#2b1d0c";
  ctx.font = "bold 20px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(label, cx, 82);

  ctx.font = "bold 26px ui-monospace, monospace";
  ctx.fillText(value, cx, 186);

  // Needle
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(needleAngle);
  ctx.strokeStyle = "#a31e1e";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-16, 0);
  ctx.lineTo(82, 0);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#33220f";
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDepthChartTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 320);
  ctx.fillStyle = "#081c28";
  ctx.fillRect(0, 0, 512, 320);

  // Grid
  ctx.strokeStyle = "rgba(80, 210, 230, 0.14)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 320);
    ctx.stroke();
  }
  for (let y = 0; y <= 320; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Bathymetric contour lines
  for (let c = 1; c <= 6; c++) {
    ctx.strokeStyle = `rgba(64, 224, 208, ${0.15 + c * 0.08})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(256, 165, 34 * c, 20 * c, -0.18, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Suite 43 marker
  ctx.fillStyle = "#f2c15a";
  ctx.beginPath();
  ctx.arc(256, 165, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#7cf0ff";
  ctx.font = "bold 18px ui-monospace, monospace";
  ctx.fillText("HADAL TRENCH · SECTOR IV", 22, 34);
  ctx.fillStyle = "#f2c15a";
  ctx.font = "bold 16px ui-monospace, monospace";
  ctx.fillText("SUITE 43 · -3,812 m", 272, 160);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStarMapTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 512, 512);

  const cx = 256;
  const cy = 256;

  // Celestial / abyssal compass circles
  ctx.strokeStyle = "rgba(88, 240, 232, 0.55)";
  ctx.lineWidth = 2;
  for (const r of [60, 125, 190, 236]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Constellation lines
  const stars: Array<[number, number, number]> = [
    [120, 140, 4], [180, 110, 3], [240, 130, 5], [310, 105, 3], [385, 145, 4],
    [140, 330, 4], [210, 365, 5], [295, 350, 3], [370, 315, 4],
    [100, 235, 3], [412, 245, 4], [256, 256, 6],
  ];

  ctx.strokeStyle = "rgba(130, 245, 255, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(stars[i][0], stars[i][1]);
    ctx.lineTo(stars[i + 1][0], stars[i + 1][1]);
  }
  for (let i = 5; i < 8; i++) {
    ctx.moveTo(stars[i][0], stars[i][1]);
    ctx.lineTo(stars[i + 1][0], stars[i + 1][1]);
  }
  ctx.stroke();

  for (const [sx, sy, sr] of stars) {
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 3.2);
    g.addColorStop(0, "rgba(180, 255, 255, 1)");
    g.addColorStop(0.5, "rgba(70, 220, 235, 0.5)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, sr * 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tiny scattered plankton stars
  for (let i = 0; i < 90; i++) {
    const sx = (i * 173 + 29) % 512;
    const sy = (i * 227 + 61) % 512;
    ctx.fillStyle = i % 3 === 0 ? "rgba(255, 224, 130, 0.65)" : "rgba(120, 245, 255, 0.6)";
    ctx.beginPath();
    ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.3, "rgba(200, 248, 255, 0.7)");
  grad.addColorStop(0.7, "rgba(80, 210, 235, 0.2)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
