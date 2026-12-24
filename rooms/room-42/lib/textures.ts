import * as THREE from "three";

// 100% procedural canvas textures — zero external image downloads.

export function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#3b2416";
  ctx.fillRect(0, 0, 512, 512);

  // Wood planks & grain
  const plankCount = 8;
  const plankH = 512 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const shade = 48 + ((p * 17) % 18);
    ctx.fillStyle = `rgb(${shade + 12}, ${Math.floor(shade * 0.62)}, ${Math.floor(shade * 0.38)})`;
    ctx.fillRect(0, y0, 512, plankH - 2);

    // Fine grain lines
    for (let i = 0; i < 28; i++) {
      ctx.strokeStyle = `rgba(20, 10, 4, ${0.08 + (i % 5) * 0.03})`;
      ctx.lineWidth = 1 + (i % 2);
      ctx.beginPath();
      const gy = y0 + (i / 28) * plankH;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(
        170,
        gy + Math.sin(i + p) * 3,
        340,
        gy - Math.cos(i + p) * 3,
        512,
        gy
      );
      ctx.stroke();
    }

    // Plank seam
    ctx.fillStyle = "#1a0e07";
    ctx.fillRect(0, y0 + plankH - 2, 512, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHullSteelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#16202b";
  ctx.fillRect(0, 0, 512, 512);

  // Brushed metallic horizontal micro-streaks
  for (let i = 0; i < 600; i++) {
    const y = Math.random() * 512;
    ctx.fillStyle =
      i % 2 === 0 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.05)";
    ctx.fillRect(0, y, 512, 1.5);
  }

  // Steel panel borders
  ctx.strokeStyle = "#0b1118";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 504);
  ctx.beginPath();
  ctx.moveTo(0, 256);
  ctx.lineTo(512, 256);
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.stroke();

  // Rivets along panel seams
  const rivetPositions = [24, 72, 120, 168, 216, 296, 344, 392, 440, 488];
  for (const pos of rivetPositions) {
    for (const edge of [16, 240, 272, 496]) {
      drawRivet(ctx, pos, edge);
      drawRivet(ctx, edge, pos);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawRivet(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  ctx.arc(x, y, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = "#0a0f15";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x - 1, y - 1, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = "#2b3b4c";
  ctx.fill();
}

export function createRugTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  // Deep nautical crimson & navy rug
  ctx.fillStyle = "#18243a";
  ctx.fillRect(0, 0, 512, 512);

  // Outer brass-gold border
  ctx.strokeStyle = "#b88c42";
  ctx.lineWidth = 18;
  ctx.strokeRect(20, 20, 472, 472);

  ctx.strokeStyle = "#5c1d28";
  ctx.lineWidth = 26;
  ctx.strokeRect(46, 46, 420, 420);

  ctx.strokeStyle = "#d4ad5a";
  ctx.lineWidth = 4;
  ctx.strokeRect(64, 64, 384, 384);

  // Center compass rose
  ctx.save();
  ctx.translate(256, 256);
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(18, -36);
    ctx.lineTo(0, i % 2 === 0 ? -135 : -92);
    ctx.lineTo(-18, -36);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? "#c89d4c" : "#6e2230";
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.fillStyle = "#18243a";
  ctx.fill();
  ctx.strokeStyle = "#e0bd6e";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGaugeTexture(label: string, unit: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  // Aged parchment dial face
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  grad.addColorStop(0, "#f3e7cb");
  grad.addColorStop(0.85, "#d8c398");
  grad.addColorStop(1, "#8d7650");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  // Tick marks
  ctx.save();
  ctx.translate(128, 128);
  for (let i = 0; i <= 24; i++) {
    const angle = (-Math.PI * 0.75) + (i / 24) * (Math.PI * 1.5);
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -108);
    ctx.lineTo(0, i % 4 === 0 ? -88 : -98);
    ctx.strokeStyle = i > 18 ? "#9e1c1c" : "#1f1a14";
    ctx.lineWidth = i % 4 === 0 ? 4 : 2;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  ctx.fillStyle = "#221a12";
  ctx.font = "bold 20px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 128, 96);
  ctx.font = "16px Georgia, serif";
  ctx.fillText(unit, 128, 176);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlowSpriteTexture(
  innerColor = "rgba(120, 255, 255, 1)",
  outerColor = "rgba(0, 120, 200, 0)"
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.35, innerColor.replace(", 1)", ", 0.55)"));
  grad.addColorStop(1, outerColor);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
