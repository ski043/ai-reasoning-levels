import * as THREE from "three";

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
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

export function createMahoganyTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [bc, bctx] = makeCanvas(512, 512);

  // Rich varnished mahogany base
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, "#3b1d14");
  grad.addColorStop(0.3, "#4d261a");
  grad.addColorStop(0.65, "#361911");
  grad.addColorStop(1, "#442116");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 512, 512);

  // Fine organic wood grain fibers
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 512;
    const width = 0.6 + Math.random() * 2.4;
    const dark = Math.random() > 0.35;
    ctx.strokeStyle = dark
      ? `rgba(22, 8, 5, ${0.12 + Math.random() * 0.24})`
      : `rgba(116, 62, 38, ${0.09 + Math.random() * 0.16})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    const wave = (Math.random() - 0.5) * 14;
    ctx.bezierCurveTo(x + wave, 170, x - wave, 340, x, 512);
    ctx.stroke();

    bctx.strokeStyle = dark ? "rgba(95,95,95,0.25)" : "rgba(155,155,155,0.2)";
    bctx.lineWidth = width;
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.bezierCurveTo(x + wave, 170, x - wave, 340, x, 512);
    bctx.stroke();
  }

  return {
    map: finalizeTexture(c, 2, 2, true),
    bumpMap: finalizeTexture(bc, 2, 2, false),
  };
}

export function createBrushedBrassTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(256, 256);
  const [bc, bctx] = makeCanvas(256, 256);

  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, "#b8904c");
  grad.addColorStop(0.5, "#d8b36b");
  grad.addColorStop(1, "#9c7538");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y++) {
    const alpha = 0.04 + Math.random() * 0.1;
    const bright = Math.random() > 0.5;
    ctx.fillStyle = bright
      ? `rgba(255, 236, 185, ${alpha})`
      : `rgba(80, 54, 18, ${alpha})`;
    ctx.fillRect(0, y, 256, 1);

    bctx.fillStyle = bright
      ? `rgba(170, 170, 170, ${alpha * 1.4})`
      : `rgba(90, 90, 90, ${alpha * 1.4})`;
    bctx.fillRect(0, y, 256, 1);
  }

  return {
    map: finalizeTexture(c, 2, 2, true),
    bumpMap: finalizeTexture(bc, 2, 2, false),
  };
}

export function createRivetedHullTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [bc, bctx] = makeCanvas(512, 512);

  // Deep ocean-slate painted steel plates
  ctx.fillStyle = "#162430";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#7c7c7c";
  bctx.fillRect(0, 0, 512, 512);

  // Subtle steel grain mottling
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 4 + Math.random() * 22;
    ctx.fillStyle =
      Math.random() > 0.5
        ? "rgba(42, 72, 92, 0.06)"
        : "rgba(8, 16, 24, 0.08)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Panel seams
  ctx.strokeStyle = "#0b141c";
  ctx.lineWidth = 4;
  bctx.strokeStyle = "#303030";
  bctx.lineWidth = 4;

  [0, 256].forEach((pos) => {
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(512, pos);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, 512);
    ctx.stroke();

    bctx.beginPath();
    bctx.moveTo(0, pos);
    bctx.lineTo(512, pos);
    bctx.stroke();

    bctx.beginPath();
    bctx.moveTo(pos, 0);
    bctx.lineTo(pos, 512);
    bctx.stroke();
  });

  // Subtle bevel highlight alongside seams
  ctx.strokeStyle = "rgba(110, 155, 180, 0.16)";
  ctx.lineWidth = 2;
  [3, 259].forEach((pos) => {
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(512, pos);
    ctx.stroke();
  });

  // Raised steel rivets along panel perimeters
  const rivetPositions = [18, 56, 94, 132, 170, 208, 238, 274, 312, 350, 388, 426, 464, 494];
  const drawRivet = (x: number, y: number) => {
    const g = ctx.createRadialGradient(x - 1.5, y - 1.5, 1, x, y, 5.5);
    g.addColorStop(0, "#3b566a");
    g.addColorStop(0.65, "#1f3241");
    g.addColorStop(1, "#0a1219");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fill();

    const bg = bctx.createRadialGradient(x, y, 1, x, y, 5.5);
    bg.addColorStop(0, "#f2f2f2");
    bg.addColorStop(0.7, "#b5b5b5");
    bg.addColorStop(1, "#505050");
    bctx.fillStyle = bg;
    bctx.beginPath();
    bctx.arc(x, y, 5.5, 0, Math.PI * 2);
    bctx.fill();
  };

  for (const p of rivetPositions) {
    drawRivet(p, 16);
    drawRivet(p, 240);
    drawRivet(p, 272);
    drawRivet(p, 496);
    drawRivet(16, p);
    drawRivet(240, p);
    drawRivet(272, p);
    drawRivet(496, p);
  }

  return {
    map: finalizeTexture(c, 3, 2, true),
    bumpMap: finalizeTexture(bc, 3, 2, false),
  };
}

export function createCompassFloorTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(1024, 1024);
  const [bc, bctx] = makeCanvas(1024, 1024);

  // Dark polished walnut parquet planks
  ctx.fillStyle = "#2b1911";
  ctx.fillRect(0, 0, 1024, 1024);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 1024, 1024);

  const plankH = 64;
  const plankW = 256;
  for (let row = 0; row < 1024 / plankH; row++) {
    const offset = (row % 2) * (plankW / 2);
    for (let col = -1; col < 1024 / plankW + 1; col++) {
      const x = col * plankW + offset;
      const y = row * plankH;
      const shade = (Math.random() - 0.5) * 16;
      ctx.fillStyle = `rgb(${46 + shade}, ${27 + shade * 0.65}, ${18 + shade * 0.5})`;
      ctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);

      // Subtle wood grain
      for (let g = 0; g < 10; g++) {
        ctx.strokeStyle =
          Math.random() > 0.5
            ? "rgba(18, 8, 4, 0.25)"
            : "rgba(95, 58, 34, 0.14)";
        ctx.lineWidth = 1.2;
        const gy = y + 5 + Math.random() * (plankH - 10);
        ctx.beginPath();
        ctx.moveTo(x + 2, gy);
        ctx.lineTo(x + plankW - 2, gy + (Math.random() - 0.5) * 4);
        ctx.stroke();
      }

      // Grooves
      ctx.strokeStyle = "#120905";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, plankW, plankH);

      bctx.strokeStyle = "#3a3a3a";
      bctx.lineWidth = 2.5;
      bctx.strokeRect(x, y, plankW, plankH);
    }
  }

  // Central inlaid brass nautical Compass Rose medallion
  const cx = 512;
  const cy = 512;

  ctx.save();
  // Dark inlaid slate medallion background
  ctx.fillStyle = "#14222c";
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.fill();

  // Concentric brass inlay rings
  [226, 212, 168, 160, 44].forEach((radius, i) => {
    ctx.strokeStyle = i % 2 === 0 ? "#cfa65b" : "#9c7538";
    ctx.lineWidth = i === 0 ? 7 : 3;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    bctx.strokeStyle = "#c8c8c8";
    bctx.lineWidth = 3;
    bctx.beginPath();
    bctx.arc(cx, cy, radius, 0, Math.PI * 2);
    bctx.stroke();
  });

  // Degree tick marks
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const inner = deg % 15 === 0 ? 180 : 196;
    const outer = 210;
    ctx.strokeStyle = deg % 45 === 0 ? "#ebd093" : "rgba(207, 166, 91, 0.55)";
    ctx.lineWidth = deg % 45 === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
    ctx.lineTo(cx + Math.cos(rad) * outer, cy + Math.sin(rad) * outer);
    ctx.stroke();
  }

  // 8-point brass & ivory compass star
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const len = i % 2 === 0 ? 164 : 116;
    const sideAngle = Math.PI / 16;

    // Bright half
    ctx.fillStyle = i % 2 === 0 ? "#e4c27c" : "#b8904c";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * len, cy + Math.sin(angle) * len);
    ctx.lineTo(
      cx + Math.cos(angle + sideAngle) * 34,
      cy + Math.sin(angle + sideAngle) * 34
    );
    ctx.closePath();
    ctx.fill();

    // Shadow half
    ctx.fillStyle = i % 2 === 0 ? "#856229" : "#61451c";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * len, cy + Math.sin(angle) * len);
    ctx.lineTo(
      cx + Math.cos(angle - sideAngle) * 34,
      cy + Math.sin(angle - sideAngle) * 34
    );
    ctx.closePath();
    ctx.fill();
  }

  // Center brass boss
  const boss = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, 22);
  boss.addColorStop(0, "#f5dfa6");
  boss.addColorStop(1, "#8d682d");
  ctx.fillStyle = boss;
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return {
    map: finalizeTexture(c, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
  };
}

export function createQuiltedVelvetTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [bc, bctx] = makeCanvas(512, 512);

  // Rich abyssal emerald-teal velvet
  ctx.fillStyle = "#12424a";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#a8a8a8";
  bctx.fillRect(0, 0, 512, 512);

  const step = 64;
  for (let y = 0; y <= 512; y += step) {
    for (let x = 0; x <= 512; x += step) {
      // Soft pillowy shading inside each diamond
      const g = ctx.createRadialGradient(x, y, 3, x, y, step * 0.7);
      g.addColorStop(0, "rgba(38, 114, 122, 0.32)");
      g.addColorStop(1, "rgba(6, 26, 32, 0.38)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, step * 0.6, 0, Math.PI * 2);
      ctx.fill();

      const bg = bctx.createRadialGradient(x, y, 2, x, y, step * 0.55);
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(1, "#666666");
      bctx.fillStyle = bg;
      bctx.beginPath();
      bctx.arc(x, y, step * 0.55, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  // Diamond stitching lines
  ctx.strokeStyle = "rgba(5, 22, 26, 0.65)";
  ctx.lineWidth = 2.5;
  bctx.strokeStyle = "#222222";
  bctx.lineWidth = 3;

  for (let i = -512; i <= 1024; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 512, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, 512);
    ctx.lineTo(i + 512, 0);
    ctx.stroke();

    bctx.beginPath();
    bctx.moveTo(i, 0);
    bctx.lineTo(i + 512, 512);
    bctx.stroke();

    bctx.beginPath();
    bctx.moveTo(i, 512);
    bctx.lineTo(i + 512, 0);
    bctx.stroke();
  }

  // Gold tufted pins at intersections
  for (let y = 0; y <= 512; y += step) {
    for (let x = 0; x <= 512; x += step) {
      ctx.fillStyle = "#c99f54";
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return {
    map: finalizeTexture(c, 2, 2, true),
    bumpMap: finalizeTexture(bc, 2, 2, false),
  };
}

export function createWovenRugTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#162d38";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle woven fiber texture
  for (let y = 0; y < 512; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(0, y, 512, 1.5);
  }

  // Art Deco gold border frames
  ctx.strokeStyle = "#c9a058";
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.strokeStyle = "#7e5e2b";
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, 428, 428);

  // Art Deco sea-fan / scalloped arcs inside
  ctx.strokeStyle = "rgba(210, 174, 102, 0.36)";
  ctx.lineWidth = 2;
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 6; col++) {
      const cx = 76 + col * 72 + (row % 2) * 36;
      const cy = 84 + row * 72;
      for (const r of [14, 26, 36]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  return finalizeTexture(c, 1, 1, true);
}

export function createBathymetricChartTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 384);

  // Deep blueprint navy parchment
  const grad = ctx.createRadialGradient(256, 192, 40, 256, 192, 320);
  grad.addColorStop(0, "#103247");
  grad.addColorStop(1, "#071824");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 384);

  // Coordinate grid
  ctx.strokeStyle = "rgba(110, 210, 220, 0.14)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 384);
    ctx.stroke();
  }
  for (let y = 0; y <= 384; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Bathymetric trench contour lines
  for (let i = 0; i < 11; i++) {
    ctx.strokeStyle =
      i > 7 ? "rgba(72, 232, 220, 0.65)" : "rgba(212, 174, 98, 0.42)";
    ctx.lineWidth = i === 9 ? 2.4 : 1.3;
    ctx.beginPath();
    for (let x = 20; x <= 492; x += 8) {
      const y =
        190 +
        Math.sin(x * 0.015 + i * 0.45) * (35 + i * 8) +
        Math.cos(x * 0.028 - i * 0.3) * 18 +
        (i - 5) * 14;
      if (x === 20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Suite 44 beacon marker
  ctx.strokeStyle = "#48f0e2";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(260, 198, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(260, 198, 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#ffcb6b";
  ctx.beginPath();
  ctx.arc(260, 198, 4, 0, Math.PI * 2);
  ctx.fill();

  // Chart border & labels
  ctx.strokeStyle = "#d2ae66";
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, 488, 360);

  ctx.fillStyle = "#e8cf94";
  ctx.font = "600 17px Georgia, serif";
  ctx.fillText("Mariana Abyssal Sector — Station 44", 26, 40);
  ctx.fillStyle = "#6ceae0";
  ctx.font = "500 13px monospace";
  ctx.fillText("DEPTH 3,840 M   •   PRESSURE 385 ATM   •   2.1°C", 26, 358);
  ctx.fillText("SUITE 44", 288, 195);

  return finalizeTexture(c, 1, 1, true);
}

export function createPressureGaugeTexture(
  title: string,
  unit: string,
  ticks: string[]
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  // Vintage ivory dial face
  const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 124);
  bg.addColorStop(0, "#f5ecd6");
  bg.addColorStop(0.85, "#dfd0b0");
  bg.addColorStop(1, "#a7926a");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.fill();

  // Danger arc in crimson on right side
  ctx.strokeStyle = "#b82e2a";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, -0.35, 0.72);
  ctx.stroke();

  // Scale ticks
  const startAngle = Math.PI * 0.78;
  const endAngle = Math.PI * 2.22;
  const totalTicks = 24;
  for (let i = 0; i <= totalTicks; i++) {
    const t = i / totalTicks;
    const angle = startAngle + t * (endAngle - startAngle);
    const isMajor = i % 4 === 0;
    const r0 = isMajor ? 82 : 92;
    const r1 = 106;
    ctx.strokeStyle = "#1f1a14";
    ctx.lineWidth = isMajor ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    ctx.stroke();
  }

  // Tick numbers
  ctx.fillStyle = "#1f1a14";
  ctx.font = "700 16px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ticks.forEach((label, idx) => {
    const t = idx / Math.max(1, ticks.length - 1);
    const angle = startAngle + t * (endAngle - startAngle);
    ctx.fillText(label, cx + Math.cos(angle) * 66, cy + Math.sin(angle) * 66);
  });

  // Title & unit
  ctx.fillStyle = "#2b2116";
  ctx.font = "600 16px Georgia, serif";
  ctx.fillText(title, cx, cy + 42);
  ctx.fillStyle = "#6e5534";
  ctx.font = "600 13px monospace";
  ctx.fillText(unit, cx, cy + 62);

  return finalizeTexture(c, 1, 1, true);
}

export function createPlaqueTexture(
  heading: string,
  subtitle: string
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);

  const grad = ctx.createLinearGradient(0, 0, 512, 160);
  grad.addColorStop(0, "#7f5d28");
  grad.addColorStop(0.5, "#cfa75f");
  grad.addColorStop(1, "#725222");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 160);

  // Dark engraved interior border
  ctx.fillStyle = "#1b140c";
  ctx.fillRect(10, 10, 492, 140);

  ctx.strokeStyle = "#d9b46c";
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, 476, 124);

  // Corner brass rivets
  [
    [28, 28],
    [484, 28],
    [28, 132],
    [484, 132],
  ].forEach(([rx, ry]) => {
    ctx.fillStyle = "#e4c27d";
    ctx.beginPath();
    ctx.arc(rx, ry, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "#f2d89b";
  ctx.font = "700 38px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(heading, 256, 66);

  ctx.fillStyle = "#cfa965";
  ctx.font = "500 20px Georgia, serif";
  ctx.fillText(subtitle, 256, 108);

  return finalizeTexture(c, 1, 1, true);
}

export function createHazardBezelTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = "#1c1712";
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = "#c9963a";
  for (let x = -64; x < 320; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 16, 64);
    ctx.lineTo(x + 36, 0);
    ctx.lineTo(x + 20, 0);
    ctx.closePath();
    ctx.fill();
  }

  return finalizeTexture(c, 3, 1, true);
}

export function createCausticsTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 512, 512);

  // Soft overlapping luminous underwater caustic filaments
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 65; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 24 + Math.random() * 64;
    const g = ctx.createRadialGradient(x, y, r * 0.45, x, y, r);
    g.addColorStop(0, "rgba(0, 0, 0, 0)");
    g.addColorStop(0.75, "rgba(38, 195, 225, 0.22)");
    g.addColorStop(0.92, "rgba(130, 245, 255, 0.34)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");

    // Tile seamlessly across borders
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return finalizeTexture(c, 2, 2, true);
}
