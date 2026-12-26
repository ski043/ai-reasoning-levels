"use client";

import * as THREE from "three";

export function createWoodFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#3a2417";
  ctx.fillRect(0, 0, 512, 512);

  const plankW = 64;
  const plankH = 256;
  const tones = ["#472d1d", "#3d2618", "#513422", "#352014", "#4b301f"];

  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 8; col++) {
      const x = col * plankW;
      const y = row * plankH + (col % 2 === 0 ? 0 : -64);
      const tone = tones[(row * 7 + col * 3) % tones.length];
      ctx.fillStyle = tone;
      ctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);
      if (y < 0) {
        ctx.fillRect(x + 1, y + 512 + 1, plankW - 2, plankH - 2);
      }

      // Subtle grain streaks
      ctx.strokeStyle = "rgba(20, 10, 4, 0.22)";
      ctx.lineWidth = 1;
      for (let g = 0; g < 10; g++) {
        const gx = x + 4 + ((g * 6 + col * 3) % (plankW - 8));
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.bezierCurveTo(gx + 2, 170, gx - 2, 340, gx, 512);
        ctx.stroke();
      }
    }
  }

  // Plank seams
  ctx.strokeStyle = "rgba(15, 7, 3, 0.65)";
  ctx.lineWidth = 2;
  for (let col = 0; col <= 8; col++) {
    ctx.beginPath();
    ctx.moveTo(col * plankW, 0);
    ctx.lineTo(col * plankW, 512);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDecoWallpaperTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#10182b";
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical silk sheen
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, "rgba(255,255,255,0.02)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.0)");
  grad.addColorStop(1, "rgba(255,255,255,0.02)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Art Deco gold fan arcs
  ctx.strokeStyle = "rgba(212, 175, 95, 0.22)";
  ctx.lineWidth = 1.5;

  const drawFan = (cx: number, cy: number) => {
    for (let r = 18; r <= 64; r += 15) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI, 0, false);
      ctx.stroke();
    }
    for (let a = 1; a <= 5; a++) {
      const ang = Math.PI + (a * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * 64, cy + Math.sin(ang) * 64);
      ctx.stroke();
    }
  };

  for (let y = 64; y <= 320; y += 64) {
    const offset = ((y / 64) % 2) * 64;
    for (let x = -64; x <= 320; x += 128) {
      drawFan(x + offset, y);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRugTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#182138";
  ctx.fillRect(0, 0, 512, 512);

  // Outer brass-gold border
  ctx.strokeStyle = "#c9a45c";
  ctx.lineWidth = 16;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.strokeStyle = "#7a2334";
  ctx.lineWidth = 18;
  ctx.strokeRect(48, 48, 416, 416);

  ctx.strokeStyle = "#d9ba73";
  ctx.lineWidth = 4;
  ctx.strokeRect(68, 68, 376, 376);

  // Geometric center diamond medallion
  ctx.save();
  ctx.translate(256, 256);
  ctx.fillStyle = "#5c1b29";
  ctx.beginPath();
  ctx.moveTo(0, -135);
  ctx.lineTo(135, 0);
  ctx.lineTo(0, 135);
  ctx.lineTo(-135, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#d9ba73";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Inner star burst
  ctx.strokeStyle = "rgba(232, 204, 138, 0.7)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const angle = (i * Math.PI) / 8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(angle) * 90, Math.sin(angle) * 90);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle fabric weave noise
  ctx.fillStyle = "rgba(255,255,255,0.03)";
  for (let i = 0; i < 3500; i++) {
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBalconyStoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#2b303d";
  ctx.fillRect(0, 0, 256, 256);

  const tiles = 4;
  const size = 256 / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const shade = 40 + ((x * 11 + y * 17) % 16);
      ctx.fillStyle = `rgb(${shade}, ${shade + 5}, ${shade + 14})`;
      ctx.fillRect(x * size + 2, y * size + 2, size - 4, size - 4);
    }
  }

  // Light frost dusting speckles
  ctx.fillStyle = "rgba(215, 230, 255, 0.14)";
  for (let i = 0; i < 1200; i++) {
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBuildingFacadeTexture(seed: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#080c17";
  ctx.fillRect(0, 0, 128, 256);

  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  const cols = 6;
  const rows = 20;
  const padX = 6;
  const padY = 5;
  const winW = (128 - padX * (cols + 1)) / cols;
  const winH = (256 - padY * (rows + 1)) / rows;

  for (let r = 0; r < rows; r++) {
    const floorLitProb = 0.25 + rand() * 0.45;
    for (let c = 0; c < cols; c++) {
      if (rand() < floorLitProb) {
        const huePick = rand();
        if (huePick < 0.68) {
          ctx.fillStyle = `rgba(255, ${205 + Math.floor(rand() * 40)}, ${120 + Math.floor(rand() * 55)}, ${0.65 + rand() * 0.35})`;
        } else if (huePick < 0.88) {
          ctx.fillStyle = `rgba(165, 225, 255, ${0.5 + rand() * 0.4})`;
        } else {
          ctx.fillStyle = `rgba(255, 145, 165, ${0.55 + rand() * 0.35})`;
        }
        ctx.fillRect(
          padX + c * (winW + padX),
          padY + r * (winH + padY),
          winW,
          winH
        );
      } else {
        ctx.fillStyle = "rgba(22, 32, 56, 0.55)";
        ctx.fillRect(
          padX + c * (winW + padX),
          padY + r * (winH + padY),
          winW,
          winH
        );
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createArtDecoPaintingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext("2d")!;

  const sky = ctx.createLinearGradient(0, 0, 0, 384);
  sky.addColorStop(0, "#090f24");
  sky.addColorStop(0.65, "#19264a");
  sky.addColorStop(1, "#2b2038");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 384);

  // Golden Art Deco sunburst rays
  ctx.save();
  ctx.translate(256, 220);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.fillStyle = i % 2 === 0 ? "rgba(232, 193, 106, 0.14)" : "transparent";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-14, -320);
    ctx.lineTo(14, -320);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Luminous golden full moon
  ctx.fillStyle = "#f7dfa0";
  ctx.beginPath();
  ctx.arc(256, 130, 52, 0, Math.PI * 2);
  ctx.fill();

  // Deco city spires
  ctx.fillStyle = "#0b0f1c";
  const spires = [
    [20, 210, 52, 174],
    [82, 170, 48, 214],
    [140, 140, 58, 244],
    [215, 115, 82, 269],
    [310, 150, 55, 234],
    [378, 185, 50, 199],
    [440, 215, 52, 169],
  ];
  for (const [x, y, w, h] of spires) {
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#d9b15f";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
  }

  // Gold border
  ctx.strokeStyle = "#e0ba6c";
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 364);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;

  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.28, "rgba(255, 245, 220, 0.85)");
  grad.addColorStop(0.65, "rgba(255, 220, 160, 0.25)");
  grad.addColorStop(1, "rgba(255, 200, 120, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface DynamicClockTexture {
  texture: THREE.CanvasTexture;
  update: (timeStr: string, subLabel: string, celebrating: boolean) => void;
}

export function createClockDisplayTexture(): DynamicClockTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let lastKey = "";

  const update = (timeStr: string, subLabel: string, celebrating: boolean) => {
    const key = `${timeStr}|${subLabel}|${celebrating}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.fillStyle = celebrating ? "#1c1306" : "#0b0f1b";
    ctx.fillRect(0, 0, 512, 192);

    ctx.strokeStyle = celebrating ? "#ffd86b" : "#c79f52";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 176);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = celebrating ? "#ffe07d" : "#f7d68b";
    ctx.font = "bold 76px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(timeStr, 256, 84);

    ctx.fillStyle = celebrating ? "#ff7a8a" : "#9fb2d9";
    ctx.font = "600 24px system-ui, -apple-system, sans-serif";
    ctx.fillText(subLabel, 256, 148);

    texture.needsUpdate = true;
  };

  update("23:58:00", "Suite 55 · New Year's Eve", false);
  return { texture, update };
}

export function createConciergeScreenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#0b1120";
  ctx.fillRect(0, 0, 512, 320);

  ctx.strokeStyle = "#d4af5f";
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, 488, 296);

  ctx.fillStyle = "#f2d28b";
  ctx.font = "bold 32px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("Grand Meridian Concierge", 256, 72);

  ctx.fillStyle = "#9fb3d9";
  ctx.font = "20px system-ui, sans-serif";
  ctx.fillText("Suite 55 · Midnight Observatory", 256, 114);

  // Mini calendar grid graphic
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 7; c++) {
      ctx.fillStyle = (r + c) % 4 === 0 ? "#8c2f3f" : "#1d3557";
      ctx.fillRect(68 + c * 54, 142 + r * 38, 44, 28);
    }
  }

  ctx.fillStyle = "#ffd980";
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("Click to check availability & book", 256, 282);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
