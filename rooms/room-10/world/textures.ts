import * as THREE from "three";

/** Deterministic random numbers so the room looks the same on every visit. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 3D value noise in the range -1..1. */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fade = (t: number) => t * t * (3 - 2 * t);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const h = (a: number, b: number, c: number) => {
    let n = (a * 374761393 + b * 668265263 + c * 1274126177) | 0;
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return (((n ^ (n >>> 16)) >>> 0) / 4294967295) * 2 - 1;
  };
  const mix = THREE.MathUtils.lerp;
  return mix(
    mix(mix(h(xi, yi, zi), h(xi + 1, yi, zi), u), mix(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    mix(mix(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), mix(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

export function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: { srgb?: boolean; repeat?: [number, number] } = {},
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(...opts.repeat);
  }
  tex.anisotropy = 8;
  return tex;
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, n: number, seed: number, alpha: number) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha * r()})` : `rgba(0,0,0,${alpha * r() * 1.5})`;
    const s = 1 + r() * 2;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

export function woodTexture(base: [number, number, number], planks: number, seed: number, repeat: [number, number]) {
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    const r = rng(seed);
    const pw = w / planks;
    for (let i = 0; i < planks; i++) {
      const k = 0.75 + r() * 0.5;
      ctx.fillStyle = `rgb(${base[0] * k},${base[1] * k},${base[2] * k})`;
      ctx.fillRect(i * pw, 0, pw, h);
      for (let g = 0; g < 70; g++) {
        const x = i * pw + r() * pw;
        ctx.strokeStyle = r() > 0.5 ? "rgba(0,0,0,0.16)" : "rgba(255,200,140,0.07)";
        ctx.lineWidth = 0.5 + r() * 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + (r() - 0.5) * 24, h * 0.33, x + (r() - 0.5) * 24, h * 0.66, x + (r() - 0.5) * 8, h);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(i * pw, 0, 2, h);
      const joint = r() * h;
      ctx.fillRect(i * pw, joint, pw, 3);
    }
    speckle(ctx, w, h, 5000, seed + 1, 0.08);
  }, { repeat });
}

export function wallpaperTexture(repeat: [number, number]) {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#12393d";
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 9000, 5, 0.07);
    // Art deco scallops, each a small rising wave of gold.
    const R = 64;
    for (let row = -1; row < 10; row++) {
      for (let col = -1; col < 6; col++) {
        const x = col * R * 2 + (row % 2 ? R : 0);
        const y = row * R;
        ctx.fillStyle = "#12393d";
        ctx.beginPath();
        ctx.arc(x, y + R, R, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = "rgba(201,160,92,0.42)";
        for (const [k, lw] of [[0.97, 3], [0.72, 1.4], [0.48, 1.4], [0.24, 1.4]]) {
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.arc(x, y + R, R * k, Math.PI, 0);
          ctx.stroke();
        }
      }
    }
  }, { repeat });
}

export function rugTexture() {
  return canvasTexture(1024, 1024, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = "#481523";
    ctx.fillRect(0, 0, w, w);
    const ring = (r: number, color: string, lw: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    ring(490, "#c49a55", 14);
    ring(462, "#1d3f45", 30);
    ring(432, "#c49a55", 5);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ctx.strokeStyle = "#c49a55";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c + Math.cos(a) * 390, c + Math.sin(a) * 390, 26, a + Math.PI * 0.5, a + Math.PI * 1.5);
      ctx.stroke();
    }
    ring(350, "#c49a55", 4);
    // A whale curled around a compass rose.
    ctx.save();
    ctx.translate(c, c);
    ctx.fillStyle = "#1d3f45";
    ctx.beginPath();
    ctx.arc(0, 0, 290, 0.25, Math.PI * 1.75);
    ctx.quadraticCurveTo(230, -250, 330, -170);
    ctx.quadraticCurveTo(250, -150, 280, -60);
    ctx.quadraticCurveTo(220, -120, 190, -140);
    ctx.arc(0, 0, 200, Math.PI * 1.72, 0.5, true);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#c49a55";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = "#e9d3a0";
    ctx.beginPath();
    ctx.arc(225, 105, 9, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 16; i++) {
      ctx.rotate(Math.PI / 8);
      const len = i % 2 ? 165 : 95;
      ctx.fillStyle = i % 4 === 1 ? "#e9d3a0" : "#c49a55";
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(14, 0);
      ctx.lineTo(-14, 0);
      ctx.fill();
    }
    ctx.restore();
    ring(40, "#1d3f45", 16);
    speckle(ctx, w, w, 60000, 9, 0.18);
  });
}

export function framedSketch(kind: "whale" | "chart" | "portrait") {
  return canvasTexture(512, 384, (ctx, w, h) => {
    ctx.fillStyle = "#d9c9a3";
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 4000, 11, 0.12);
    ctx.strokeStyle = "#3a2c1c";
    ctx.fillStyle = "#3a2c1c";
    ctx.lineWidth = 2.5;
    ctx.font = "italic 22px Georgia, serif";
    ctx.textAlign = "center";
    if (kind === "whale") {
      ctx.beginPath();
      ctx.moveTo(60, 190);
      ctx.bezierCurveTo(90, 110, 260, 110, 370, 180);
      ctx.quadraticCurveTo(410, 185, 430, 140);
      ctx.quadraticCurveTo(440, 165, 470, 150);
      ctx.quadraticCurveTo(460, 190, 420, 200);
      ctx.bezierCurveTo(330, 260, 140, 265, 60, 190);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(130, 185, 5, 0, 7);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(62, 193);
      ctx.quadraticCurveTo(100, 215, 160, 205);
      ctx.moveTo(180, 215);
      ctx.quadraticCurveTo(190, 290, 270, 300);
      ctx.quadraticCurveTo(230, 260, 230, 225);
      ctx.stroke();
      for (let i = 0; i < 9; i++) {
        ctx.beginPath();
        ctx.moveTo(75 + i * 9, 208 + i * 4);
        ctx.quadraticCurveTo(190, 235 + i * 3, 300, 215 + i * 2);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillText("Fig. 4: her eye is the size of my head", w / 2, 345);
      ctx.fillText("Balaenoptera ignota, 'Marigold'", w / 2, 45);
    } else if (kind === "chart") {
      const r = rng(3);
      for (let i = 0; i < 14; i++) {
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 30; x <= w - 30; x += 8) {
          const y = 60 + i * 19 + Math.sin(x * 0.02 + i) * 8 + (x > 180 && x < 320 ? Math.sin(x * 0.4) * r() * 16 : 0);
          if (x === 30) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.fillText("Hydrophone trace, night 9,114", w / 2, 40);
      ctx.fillText("She answered!", w / 2, 355);
    } else {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(w / 2, 150, 55, 70, 0, 0, 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2 + 10, 95, 62, Math.PI * 0.95, Math.PI * 2.1);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(w / 2 + 62, 88, 28, 0, 7);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(150, 320);
      ctx.quadraticCurveTo(170, 230, 256, 225);
      ctx.quadraticCurveTo(342, 230, 362, 320);
      ctx.stroke();
      ctx.beginPath();
      for (const x of [235, 277]) {
        ctx.moveTo(x - 9, 145);
        ctx.quadraticCurveTo(x, 138, x + 9, 145);
      }
      ctx.moveTo(240, 188);
      ctx.quadraticCurveTo(256, 197, 274, 186);
      ctx.stroke();
      ctx.fillText("Dr. Ottilie Vane, 1931", w / 2, 355);
    }
  });
}

/** Luminous paint: only visible once the lamps are out. */
export function glowWriting(lines: string[], color: string, w = 1024, h = 512, size = 58) {
  return canvasTexture(w, h, (ctx) => {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `italic ${size}px "Snell Roundhand", "Segoe Script", Georgia, cursive`;
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
    ctx.fillStyle = color;
    lines.forEach((line, i) => ctx.fillText(line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.35));
  });
}

export function starChart() {
  return canvasTexture(1024, 1024, (ctx, w) => {
    const r = rng(77);
    ctx.shadowBlur = 8;
    for (let i = 0; i < 700; i++) {
      const x = r() * w, y = r() * w, s = r() ** 3 * 3.6 + 0.7;
      const c = r() > 0.8 ? "#ffe9a8" : "#a8fff0";
      ctx.fillStyle = ctx.shadowColor = c;
      ctx.beginPath();
      ctx.arc(x, y, s, 0, 7);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(150,255,230,0.45)";
    ctx.shadowColor = "#8ff";
    ctx.lineWidth = 2;
    // A constellation in the shape of a whale.
    const pts = [[260, 520], [340, 430], [480, 410], [620, 450], [720, 520], [800, 440], [860, 470], [790, 540], [830, 610], [720, 560], [600, 620], [440, 630], [320, 600], [260, 520]];
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.fillStyle = "#fff";
    for (const [x, y] of [...pts, [350, 510]]) {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, 7);
      ctx.fill();
    }
    ctx.font = "italic 34px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#a8fff0";
    ctx.fillText("the sky, as I remember it", w / 2, 760);
  });
}

export function gaugeDial() {
  return canvasTexture(512, 512, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = "#e9dcc0";
    ctx.beginPath();
    ctx.arc(c, c, c, 0, 7);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = "#2a1d10";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 50; i++) {
      const a = Math.PI * 0.75 + (i / 50) * Math.PI * 1.5;
      const r1 = i % 10 === 0 ? 190 : 210;
      ctx.lineWidth = i % 10 === 0 ? 7 : 2.5;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      ctx.lineTo(c + Math.cos(a) * 232, c + Math.sin(a) * 232);
      ctx.stroke();
      if (i % 10 === 0) {
        ctx.font = "bold 36px Georgia, serif";
        ctx.fillText(String(i / 10), c + Math.cos(a) * 154, c + Math.sin(a) * 154);
      }
    }
    ctx.font = "28px Georgia, serif";
    ctx.fillText("DEPTH", c, c - 62);
    ctx.fillText("× 1000 metres", c, c + 92);
    ctx.font = "bold 40px Georgia, serif";
    ctx.fillText("3812", c, c + 140);
  });
}

export function labelPlate(text: string, sub = "") {
  return canvasTexture(512, 160, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#8b6a32");
    g.addColorStop(0.5, "#d8b36a");
    g.addColorStop(1, "#7a5a28");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#3a2a10";
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = "#241706";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold ${sub ? 54 : 66}px Georgia, serif`;
    ctx.fillText(text, w / 2, sub ? h * 0.4 : h / 2, w - 48);
    if (sub) {
      ctx.font = "italic 30px Georgia, serif";
      ctx.fillText(sub, w / 2, h * 0.72);
    }
  });
}

export function ledgerPages() {
  return canvasTexture(1024, 640, (ctx, w, h) => {
    ctx.fillStyle = "#e8d9b5";
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 7000, 21, 0.1);
    const g = ctx.createLinearGradient(w / 2 - 60, 0, w / 2 + 60, 0);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, "rgba(60,30,0,0.45)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(w / 2 - 60, 0, 120, h);
    ctx.fillStyle = "#2d1d0d";
    ctx.textAlign = "center";
    ctx.font = "bold 46px Georgia, serif";
    ctx.fillText("Guest Register", w / 4, 80);
    ctx.fillText("Reservations", (w * 3) / 4, 80);
    ctx.strokeStyle = "rgba(60,40,20,0.35)";
    const r = rng(8);
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < 9; i++) {
        const y = 150 + i * 50;
        const x0 = side * (w / 2) + 50;
        ctx.beginPath();
        ctx.moveTo(x0, y + 8);
        ctx.lineTo(x0 + w / 2 - 100, y + 8);
        ctx.stroke();
        ctx.save();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "rgba(30,20,60,0.7)";
        ctx.beginPath();
        let x = x0 + 10;
        const end = x0 + 90 + r() * 280;
        ctx.moveTo(x, y);
        while (x < end) {
          x += 6 + r() * 8;
          ctx.quadraticCurveTo(x - 6, y - 22 * r(), x, y - r() * 6);
        }
        if (i < 6) ctx.stroke();
        ctx.restore();
      }
    }
    ctx.font = "italic 30px Georgia, serif";
    ctx.fillText("click to reserve your nights", (w * 3) / 4, h - 45);
  });
}

export function softDot(inner = "rgba(255,255,255,1)") {
  return canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, inner);
    g.addColorStop(0.35, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}
