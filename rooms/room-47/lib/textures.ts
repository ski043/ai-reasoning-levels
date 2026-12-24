import * as THREE from "three";

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createWoodFloorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#5c3a21";
  ctx.fillRect(0, 0, 512, 512);

  const planks = 8;
  const plankH = 512 / planks;
  const tones = ["#6b4428", "#5e3a20", "#734b2c", "#54321a", "#674124", "#623d22"];

  for (let i = 0; i < planks; i++) {
    const y = i * plankH;
    const base = tones[i % tones.length];
    ctx.fillStyle = base;
    ctx.fillRect(0, y, 512, plankH);

    // Subtle wood grain streaks
    for (let g = 0; g < 26; g++) {
      const gy = y + (g / 26) * plankH;
      ctx.strokeStyle =
        g % 3 === 0 ? "rgba(32, 16, 6, 0.16)" : "rgba(180, 128, 76, 0.08)";
      ctx.lineWidth = 1 + (g % 2);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= 512; x += 64) {
        const wave = Math.sin(x * 0.015 + i * 1.7 + g) * 2.2;
        ctx.lineTo(x, gy + wave);
      }
      ctx.stroke();
    }

    // Horizontal plank seam
    ctx.fillStyle = "rgba(24, 12, 4, 0.55)";
    ctx.fillRect(0, y, 512, 2);

    // Staggered vertical plank joint
    const jointX = ((i * 197 + 80) % 440) + 36;
    ctx.fillRect(jointX, y, 2, plankH);
  }

  return toTexture(canvas, 4, 4);
}

export function createWoodBeamTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#3f2614";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle =
      i % 2 === 0 ? "rgba(20, 10, 4, 0.25)" : "rgba(128, 86, 48, 0.1)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const y = (i / 40) * 256;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + Math.sin(i) * 4, 170, y - Math.cos(i) * 4, 256, y);
    ctx.stroke();
  }
  return toTexture(canvas, 2, 1);
}

export function createWallPlasterTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#e6d8c3";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle warm damask / plaster variation
  for (let i = 0; i < 900; i++) {
    const x = (i * 73) % 512;
    const y = (i * 139) % 512;
    const r = 10 + (i % 24);
    ctx.fillStyle =
      i % 2 === 0 ? "rgba(198, 174, 140, 0.08)" : "rgba(255, 248, 236, 0.09)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Delicate vertical wallpaper stripe
  for (let x = 0; x < 512; x += 32) {
    ctx.fillStyle = "rgba(165, 136, 98, 0.07)";
    ctx.fillRect(x, 0, 12, 512);
  }

  return toTexture(canvas, 3, 2);
}

export function createTartanRugTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#6c161d";
  ctx.fillRect(0, 0, 512, 512);

  const step = 64;
  // Deep forest green bands
  ctx.fillStyle = "rgba(17, 68, 42, 0.85)";
  for (let i = 0; i < 512; i += step) {
    ctx.fillRect(i, 0, 26, 512);
    ctx.fillRect(0, i, 512, 26);
  }

  // Midnight navy intersecting lines
  ctx.fillStyle = "rgba(15, 28, 46, 0.65)";
  for (let i = 8; i < 512; i += step) {
    ctx.fillRect(i, 0, 10, 512);
    ctx.fillRect(0, i, 512, 10);
  }

  // Warm gold accent threads
  ctx.fillStyle = "rgba(218, 176, 82, 0.85)";
  for (let i = 44; i < 512; i += step) {
    ctx.fillRect(i, 0, 3, 512);
    ctx.fillRect(0, i, 512, 3);
  }

  // Woven fabric grain
  ctx.fillStyle = "rgba(255, 245, 225, 0.05)";
  for (let y = 0; y < 512; y += 4) {
    ctx.fillRect(0, y, 512, 1);
  }

  // Ornate border
  ctx.strokeStyle = "#d4a84f";
  ctx.lineWidth = 10;
  ctx.strokeRect(16, 16, 480, 480);
  ctx.strokeStyle = "#16442b";
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, 456, 456);

  return toTexture(canvas, 1, 1);
}

export function createStoneHearthTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#524c46";
  ctx.fillRect(0, 0, 512, 512);

  const stoneColors = [
    "#7c7369",
    "#696159",
    "#8a7f73",
    "#5f5851",
    "#756b60",
    "#6f6860",
  ];
  const rows = 8;
  const rowH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    let x = r % 2 === 0 ? 0 : -36;
    let idx = r * 7;
    while (x < 512) {
      const w = 68 + ((idx * 37) % 52);
      const col = stoneColors[idx % stoneColors.length];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(x + 3, r * rowH + 3, w - 6, rowH - 6, 8);
      ctx.fill();

      // Subtle highlight
      ctx.fillStyle = "rgba(255, 248, 238, 0.08)";
      ctx.fillRect(x + 8, r * rowH + 6, w - 16, 6);

      x += w;
      idx++;
    }
  }

  return toTexture(canvas, 1.5, 1.8);
}

export function createWinterPaintingTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 340);

  // Midnight winter sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 220);
  sky.addColorStop(0, "#0b1930");
  sky.addColorStop(0.55, "#19385a");
  sky.addColorStop(1, "#3b5d7a");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 340);

  // Glowing full moon
  const moonGlow = ctx.createRadialGradient(380, 76, 8, 380, 76, 64);
  moonGlow.addColorStop(0, "rgba(255, 248, 220, 0.95)");
  moonGlow.addColorStop(0.3, "rgba(255, 235, 180, 0.45)");
  moonGlow.addColorStop(1, "rgba(255, 235, 180, 0)");
  ctx.fillStyle = moonGlow;
  ctx.fillRect(310, 10, 140, 140);

  // Distant snowy peaks
  ctx.fillStyle = "#b8cbe0";
  ctx.beginPath();
  ctx.moveTo(0, 220);
  ctx.lineTo(95, 130);
  ctx.lineTo(190, 200);
  ctx.lineTo(300, 118);
  ctx.lineTo(420, 195);
  ctx.lineTo(512, 145);
  ctx.lineTo(512, 340);
  ctx.lineTo(0, 340);
  ctx.closePath();
  ctx.fill();

  // Snow foreground hill
  ctx.fillStyle = "#e6eff8";
  ctx.beginPath();
  ctx.moveTo(0, 230);
  ctx.quadraticCurveTo(256, 195, 512, 238);
  ctx.lineTo(512, 340);
  ctx.lineTo(0, 340);
  ctx.closePath();
  ctx.fill();

  // Cozy alpine chalet
  ctx.fillStyle = "#4d2f1c";
  ctx.fillRect(190, 198, 92, 56);
  ctx.fillStyle = "#f4f8fc";
  ctx.beginPath();
  ctx.moveTo(176, 202);
  ctx.lineTo(236, 160);
  ctx.lineTo(296, 202);
  ctx.closePath();
  ctx.fill();

  // Warm glowing cottage windows
  ctx.fillStyle = "#ffcb6b";
  ctx.fillRect(206, 214, 18, 20);
  ctx.fillRect(248, 214, 18, 20);

  // Pine trees
  const drawPine = (px: number, py: number, scale: number) => {
    ctx.fillStyle = "#163827";
    for (let layer = 0; layer < 3; layer++) {
      const ly = py - layer * 18 * scale;
      const w = (32 - layer * 7) * scale;
      ctx.beginPath();
      ctx.moveTo(px, ly - 28 * scale);
      ctx.lineTo(px - w, ly);
      ctx.lineTo(px + w, ly);
      ctx.closePath();
      ctx.fill();
    }
  };
  drawPine(90, 260, 1.2);
  drawPine(140, 250, 0.9);
  drawPine(355, 255, 1.15);
  drawPine(415, 265, 1.3);

  // Snowflakes
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  for (let i = 0; i < 65; i++) {
    const sx = (i * 83 + 17) % 512;
    const sy = (i * 59 + 11) % 300;
    ctx.beginPath();
    ctx.arc(sx, sy, 1.3 + (i % 2), 0, Math.PI * 2);
    ctx.fill();
  }

  return toTexture(canvas, 1, 1);
}

export function createGiftWrapTexture(
  baseColor: string,
  accentColor: string
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 10;
  for (let i = -256; i < 512; i += 40) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(255, 245, 210, 0.55)";
  for (let x = 20; x < 256; x += 48) {
    for (let y = 20; y < 256; y += 48) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return toTexture(canvas, 1, 1);
}

export function createPlaqueTexture(
  text: string,
  bg = "#b58d3d",
  fg = "#261607"
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 96);
  const grad = ctx.createLinearGradient(0, 0, 256, 96);
  grad.addColorStop(0, bg);
  grad.addColorStop(0.5, "#dfc074");
  grad.addColorStop(1, bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 96);

  ctx.strokeStyle = fg;
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 240, 80);

  ctx.fillStyle = fg;
  ctx.font = "bold 32px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 50);

  return toTexture(canvas, 1, 1);
}

export function createClockFaceTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#f4ebd6";
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#5c3c16";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.stroke();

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
  ctx.fillStyle = "#2b1b0a";
  ctx.font = "bold 20px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const x = 128 + Math.cos(angle) * 92;
    const y = 128 + Math.sin(angle) * 92;
    ctx.fillText(numerals[i], x, y);
  }

  return toTexture(canvas, 1, 1);
}

export function createSnowflakeSpriteTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.4, "rgba(235, 245, 255, 0.75)");
  grad.addColorStop(1, "rgba(235, 245, 255, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createFrostedGlassTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  const corners = [
    [0, 0],
    [256, 0],
    [0, 256],
    [256, 256],
  ];
  for (const [cx, cy] of corners) {
    const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, 110);
    grad.addColorStop(0, "rgba(225, 242, 255, 0.55)");
    grad.addColorStop(0.55, "rgba(210, 232, 250, 0.16)");
    grad.addColorStop(1, "rgba(210, 232, 250, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
