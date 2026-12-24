"use client";

import * as THREE from "three";

export function createWoodTexture(
  baseHex: string,
  grainHex: string,
  planks = 6
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 512 / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * plankH;
    // Slight per-plank warmth variation
    ctx.fillStyle =
      p % 2 === 0 ? "rgba(255,235,205,0.04)" : "rgba(20,10,4,0.06)";
    ctx.fillRect(0, y0, 512, plankH);

    // Wood grain streaks
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      const gy = y0 + (i / 18) * plankH;
      ctx.moveTo(0, gy);
      for (let x = 0; x <= 512; x += 32) {
        const wave = Math.sin(x * 0.02 + p * 2.1 + i) * 2.2;
        ctx.lineTo(x, gy + wave);
      }
      ctx.lineWidth = 1 + (i % 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Plank seam
    ctx.fillStyle = "rgba(18, 9, 4, 0.45)";
    ctx.fillRect(0, y0, 512, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#3a3632";
  ctx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const rowH = 512 / rows;
  const palette = ["#5d5750", "#6c655d", "#514b45", "#766e64", "#49443f"];

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 44;
    let x = -offset;
    let idx = r * 7;
    while (x < 512) {
      const w = 72 + ((idx * 31) % 48);
      ctx.fillStyle = palette[idx % palette.length];
      ctx.fillRect(x + 3, r * rowH + 3, w - 6, rowH - 6);
      // Subtle highlight
      ctx.fillStyle = "rgba(255,248,236,0.08)";
      ctx.fillRect(x + 4, r * rowH + 4, w - 8, 5);
      x += w;
      idx++;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createNordicRugTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  // Deep crimson base
  ctx.fillStyle = "#6e1d24";
  ctx.fillRect(0, 0, 512, 512);

  // Cream & forest green borders
  ctx.strokeStyle = "#e8dcc4";
  ctx.lineWidth = 14;
  ctx.strokeRect(22, 22, 468, 468);

  ctx.strokeStyle = "#1f4d36";
  ctx.lineWidth = 10;
  ctx.strokeRect(44, 44, 424, 424);

  ctx.strokeStyle = "#d4a64a";
  ctx.lineWidth = 4;
  ctx.strokeRect(62, 62, 388, 388);

  // Geometric Nordic diamonds & snowflakes
  const drawStar = (cx: number, cy: number, r: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    for (let a = 0; a < 4; a++) {
      const ang = (a * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(ang) * r, cy - Math.sin(ang) * r);
      ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  };

  drawStar(256, 256, 56, "#e8dcc4");
  drawStar(150, 150, 26, "#d4a64a");
  drawStar(362, 150, 26, "#d4a64a");
  drawStar(150, 362, 26, "#d4a64a");
  drawStar(362, 362, 26, "#d4a64a");

  // Woven fabric noise
  ctx.fillStyle = "rgba(255,255,255,0.03)";
  for (let y = 0; y < 512; y += 4) {
    ctx.fillRect(0, y, 512, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPlaidTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#7a1b22";
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = "rgba(20, 68, 42, 0.72)";
  for (let i = 0; i < 256; i += 64) {
    ctx.fillRect(i, 0, 24, 256);
    ctx.fillRect(0, i, 256, 24);
  }

  ctx.fillStyle = "rgba(226, 186, 98, 0.85)";
  for (let i = 44; i < 256; i += 64) {
    ctx.fillRect(i, 0, 4, 256);
    ctx.fillRect(0, i, 256, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,244,214,0.65)");
  grad.addColorStop(1, "rgba(255,244,214,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}
