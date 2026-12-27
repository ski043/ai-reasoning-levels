import * as THREE from "three";

/* Every texture in the room is painted here, on a canvas, when the page loads. */

export function seeded(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

type Draw = (g: CanvasRenderingContext2D, w: number, h: number, rand: () => number) => void;

export function canvasTexture(w: number, h: number, draw: Draw, seed = 1, srgb = true): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h, seeded(seed));
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Repeats the texture every `size` metres (the meshes carry their coordinates in metres). */
function tile(texture: THREE.Texture, sizeX: number, sizeY = sizeX) {
  // the model's v runs downwards, so a negative repeat keeps pictures the right way up
  texture.repeat.set(1 / sizeX, -1 / sizeY);
  return texture;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, rand: () => number, count: number, alpha: number, size = 2) {
  for (let i = 0; i < count; i++) {
    const light = rand() > 0.5;
    g.fillStyle = light ? `rgba(255,255,255,${alpha * rand()})` : `rgba(0,0,0,${alpha * rand()})`;
    g.fillRect(rand() * w, rand() * h, size * rand() + 1, size * rand() + 1);
  }
}

/** Soft blotches that wrap around the edges, so tiles do not show seams. */
function mottle(g: CanvasRenderingContext2D, w: number, h: number, rand: () => number, count: number, radius: number, alpha: number) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = radius * (0.4 + rand());
    const tone = rand() > 0.5 ? "255,240,220" : "0,0,0";
    for (const dx of [-w, 0, w]) {
      for (const dy of [-h, 0, h]) {
        const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        grad.addColorStop(0, `rgba(${tone},${alpha})`);
        grad.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = grad;
        g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
  }
}

function grain(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rand: () => number, lines: number, along: "x" | "y") {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  for (let i = 0; i < lines; i++) {
    const t = rand();
    g.strokeStyle = rand() > 0.6 ? `rgba(255,205,150,${0.04 + rand() * 0.07})` : `rgba(20,6,0,${0.08 + rand() * 0.2})`;
    g.lineWidth = 0.6 + rand() * 1.8;
    g.beginPath();
    const phase = rand() * 6;
    const wobble = rand() * 4;
    for (let k = 0; k <= 12; k++) {
      const u = k / 12;
      const off = Math.sin(u * 5 + phase) * wobble;
      const px = along === "x" ? x + u * w : x + t * w + off;
      const py = along === "x" ? y + t * h + off : y + u * h;
      if (k) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.stroke();
  }
  g.restore();
}

export function wallpaper() {
  return tile(
    canvasTexture(512, 640, (g, w, h, rand) => {
      g.fillStyle = "#16383d";
      g.fillRect(0, 0, w, h);
      mottle(g, w, h, rand, 40, 90, 0.05);
      const fan = (cx: number, cy: number) => {
        g.strokeStyle = "rgba(201,158,80,0.62)";
        for (let ring = 1; ring <= 4; ring++) {
          g.lineWidth = ring === 4 ? 3.5 : 1.6;
          g.beginPath();
          g.arc(cx, cy, ring * 29, Math.PI, Math.PI * 2);
          g.stroke();
        }
        g.lineWidth = 1.4;
        for (let i = 1; i < 10; i++) {
          const a = Math.PI + (i / 10) * Math.PI;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * 29, cy + Math.sin(a) * 29);
          g.lineTo(cx + Math.cos(a) * 116, cy + Math.sin(a) * 116);
          g.stroke();
        }
        g.fillStyle = "rgba(226,188,104,0.8)";
        g.beginPath();
        g.arc(cx, cy, 9, Math.PI, Math.PI * 2);
        g.fill();
      };
      for (let row = -1; row <= 5; row++) {
        for (let col = -1; col <= 2; col++) fan(col * 256 + (row % 2 ? 128 : 0) + 128, row * 160 + 160);
      }
      speckle(g, w, h, rand, 9000, 0.06);
    }),
    0.72,
    0.9,
  );
}

export function herringbone() {
  const texture = canvasTexture(1024, 1024, (g, w, _h, rand) => {
    const n = 4;
    const period = 2 * n;
    const cells = period * 2;
    const c = w / cells;
    g.fillStyle = "#1a0d06";
    g.fillRect(0, 0, w, w);
    const shade = new Map<string, number>();
    const tone = (key: string) => {
      if (!shade.has(key)) shade.set(key, rand());
      return shade.get(key)!;
    };
    const wrap = (v: number) => ((v % cells) + cells) % cells;
    const plank = (x: number, y: number, pw: number, ph: number, t: number, along: "x" | "y") => {
      for (const dx of [-w, 0, w]) {
        for (const dy of [-w, 0, w]) {
          if (x + dx > w || y + dy > w || x + dx + pw < 0 || y + dy + ph < 0) continue;
          g.fillStyle = `hsl(${21 + t * 9}, ${48 + t * 10}%, ${17 + t * 13}%)`;
          g.fillRect(x + dx + 1, y + dy + 1, pw - 2, ph - 2);
          grain(g, x + dx + 1, y + dy + 1, pw - 2, ph - 2, seeded(Math.floor(t * 100000) + 1), 16, along);
        }
      }
    };
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const k = (((i - j) % period) + period) % period;
        if (k === 0) plank(i * c, j * c, n * c, c, tone(`h${wrap(i)},${wrap(j)}`), "x");
        if (k === 2 * n - 1) plank(i * c, j * c, c, n * c, tone(`v${wrap(i)},${wrap(j)}`), "y");
      }
    }
  }, 11);
  tile(texture, 1.6);
  texture.rotation = Math.PI / 4;
  return texture;
}

export function wood(base = "#4a2816", seed = 3) {
  return tile(
    canvasTexture(512, 512, (g, w, h, rand) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      mottle(g, w, h, rand, 26, 110, 0.09);
      grain(g, 0, 0, w, h, rand, 190, "x");
    }, seed),
    1.1,
  );
}

export function weave(base: string, seed: number, contrast = 0.12, size = 0.5) {
  return tile(
    canvasTexture(256, 256, (g, w, h, rand) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < w; i += 2) {
        g.fillStyle = `rgba(0,0,0,${rand() * contrast})`;
        g.fillRect(i, 0, 1, h);
        g.fillStyle = `rgba(255,255,255,${rand() * contrast * 0.6})`;
        g.fillRect(0, i, w, 1);
      }
      mottle(g, w, h, rand, 20, 50, contrast * 0.5);
      speckle(g, w, h, rand, 2500, contrast);
    }, seed),
    size,
  );
}

export function knit() {
  return tile(
    canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = "#6d1420";
      g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 32) {
        for (let y = -32; y < h; y += 16) {
          for (const s of [-1, 1]) {
            g.strokeStyle = s < 0 ? "rgba(255,150,140,0.2)" : "rgba(30,0,0,0.35)";
            g.lineWidth = 6;
            g.beginPath();
            g.moveTo(x + 16, y + 20);
            g.lineTo(x + 16 + s * 10, y + 4);
            g.stroke();
          }
        }
      }
    }),
    0.3,
  );
}

export function stone(base: string, seed: number, size = 0.8) {
  return tile(
    canvasTexture(512, 512, (g, w, h, rand) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      mottle(g, w, h, rand, 90, 60, 0.13);
      speckle(g, w, h, rand, 14000, 0.2, 3);
    }, seed),
    size,
  );
}

export function ashlar() {
  return tile(
    canvasTexture(512, 512, (g, w, h, rand) => {
      g.fillStyle = "#2b2b31";
      g.fillRect(0, 0, w, h);
      for (let row = 0; row < 8; row++) {
        let x = (row % 2) * 40;
        while (x < w + 40) {
          const bw = 80 + rand() * 70;
          const l = 24 + rand() * 12;
          g.fillStyle = `hsl(235, 7%, ${l}%)`;
          g.fillRect(x + 2, row * 64 + 2, bw - 3, 60);
          if (x + bw > w) g.fillRect(x - w + 2, row * 64 + 2, bw - 3, 60);
          x += bw;
        }
      }
      mottle(g, w, h, rand, 60, 50, 0.09);
      speckle(g, w, h, rand, 9000, 0.2, 3);
    }, 8),
    2,
  );
}

export function ceiling() {
  return tile(
    canvasTexture(512, 512, (g, w, h, rand) => {
      g.fillStyle = "#1c2444";
      g.fillRect(0, 0, w, h);
      mottle(g, w, h, rand, 60, 80, 0.07);
      for (let i = 0; i < 46; i++) {
        const x = 8 + rand() * (w - 16);
        const y = 8 + rand() * (h - 16);
        const r = 1 + rand() * rand() * 5;
        g.fillStyle = "rgba(214,170,90,0.75)";
        g.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const rr = k % 2 ? r * 0.35 : r;
          g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        g.fill();
      }
    }, 5),
    2.2,
  );
}

export function rug(width: number, depth: number, centreZ: number) {
  const texture = canvasTexture(1024, Math.round((1024 * depth) / width), (g, w, h, rand) => {
    const frame = (m: number, color: string) => {
      g.fillStyle = color;
      g.fillRect(m, m, w - 2 * m, h - 2 * m);
    };
    frame(0, "#20162b");
    frame(16, "#c29a52");
    frame(24, "#12343a");
    frame(78, "#c29a52");
    frame(84, "#5b0f1c");
    frame(96, "#d8c49a");
    frame(100, "#6a1422");
    g.strokeStyle = "rgba(220,188,116,0.85)";
    g.lineWidth = 3;
    // stepped triangles round the border
    for (let x = 40; x < w - 40; x += 46) {
      for (const [y, s] of [[30, 1], [h - 30, -1]]) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 20, y + 40 * s);
        g.lineTo(x + 40, y);
        g.stroke();
      }
    }
    for (let y = 80; y < h - 80; y += 46) {
      for (const [x, s] of [[30, 1], [w - 30, -1]]) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 40 * s, y + 20);
        g.lineTo(x, y + 40);
        g.stroke();
      }
    }
    // the medallion: a clock of sunbursts
    g.save();
    g.translate(w / 2, h / 2);
    for (let i = 0; i < 48; i++) {
      g.rotate((Math.PI * 2) / 48);
      g.fillStyle = i % 2 ? "#14404a" : "#c29a52";
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, i % 4 === 0 ? 250 : 215, -0.045, 0.045);
      g.fill();
    }
    for (const [r, color] of [[180, "#d8c49a"], [170, "#1c1530"], [120, "#c29a52"], [112, "#5b0f1c"], [62, "#d8c49a"], [54, "#12343a"]] as const) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#e6c77e";
    g.font = "26px Didot, 'Bodoni 72', Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      g.fillText(n, Math.cos(a) * 145, Math.sin(a) * 145);
    });
    g.font = "italic 44px Didot, Georgia, serif";
    g.fillText("73", 0, 2);
    g.restore();
    // corner fans
    for (const [cx, cy, a0] of [[100, 100, 0], [w - 100, 100, 1], [w - 100, h - 100, 2], [100, h - 100, 3]]) {
      for (let r = 40; r <= 130; r += 22) {
        g.beginPath();
        g.arc(cx, cy, r, (a0 * Math.PI) / 2, ((a0 + 1) * Math.PI) / 2);
        g.stroke();
      }
    }
    speckle(g, w, h, rand, 45000, 0.28, 2);
  }, 21);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.repeat.set(1 / width, -1 / depth);
  texture.offset.set(0.5, 0.5 + (1 + centreZ) / depth);
  return texture;
}

export function engraving(text: string) {
  const texture = canvasTexture(512, 170, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#8a6a2c");
    grad.addColorStop(0.5, "#e8c87a");
    grad.addColorStop(1, "#8a6a2c");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#3a2708";
    g.lineWidth = 4;
    g.strokeRect(12, 12, w - 24, h - 24);
    g.fillStyle = "#2a1a04";
    g.textAlign = "center";
    g.textBaseline = "middle";
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      g.font = `600 ${i === 0 ? 46 : 30}px Didot, 'Bodoni 72', Georgia, serif`;
      g.fillText(line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 52);
    });
  });
  return texture;
}

/** A soft round dot, for particles and contact shadows. */
export function dot(hard = 0.15) {
  return canvasTexture(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(hard, "rgba(255,255,255,0.9)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
}
