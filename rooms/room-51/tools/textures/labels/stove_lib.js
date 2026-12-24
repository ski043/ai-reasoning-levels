// Drawing helpers for the stove labels. Every texture is painted once on canvases and written out as colour (c), roughness (r) or normal (n).
const mul32 = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const mod = (a, n) => ((a % n) + n) % n;
function vnoise(x, y, s, px) { // value noise 0..1, repeats every px cells in x
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const x0 = px ? mod(ix, px) : ix, x1 = px ? mod(ix + 1, px) : ix + 1;
  return (hash(x0, iy, s) * (1 - u) + hash(x1, iy, s) * u) * (1 - v) + (hash(x0, iy + 1, s) * (1 - u) + hash(x1, iy + 1, s) * u) * v;
}
function fbm(x, y, s, oct = 4, px = 0) { let a = 0.5, r = 0, n = 0; for (let i = 0; i < oct; i++) { r += a * vnoise(x, y, s + i, px); n += a; a *= 0.5; x *= 2; y *= 2; px *= 2; } return r / n; }
const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const C = { choc: "#35190f", choc2: "#4a2617", ink: "#2c140b", cream: "#f0e2c4", gold: "#c8953c", goldLight: "#ebc678", red: "#8f191f", redDark: "#6b1016", green: "#1f4a35" };

function layer(W, H, fill) { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d", { willReadFrequently: true }); if (fill) { g.fillStyle = fill; g.fillRect(0, 0, W, H); } return g; }

function arcText(g, text, cx, cy, r, mid, spacing = 0, inside = false) { // mid: angle of the middle in degrees, 0 = top, clockwise
  const w = [...text].map((ch) => g.measureText(ch).width + spacing), total = w.reduce((a, b) => a + b, 0) - spacing;
  let a = (mid * Math.PI) / 180 + ((inside ? 1 : -1) * total) / 2 / r;
  g.save(); g.textAlign = "center"; g.textBaseline = "alphabetic";
  [...text].forEach((ch, i) => {
    const h = (w[i] - spacing) / 2 / r; a += inside ? -h : h;
    g.save(); g.translate(cx + Math.sin(a) * r, cy - Math.cos(a) * r); g.rotate(inside ? a + Math.PI : a); g.fillText(ch, 0, 0); g.restore();
    a += (inside ? -1 : 1) * ((w[i] - spacing) / 2 + spacing) / r;
  });
  g.restore();
}
function spaced(g, text, x, y, spacing = 0) { // centred text with letter spacing
  g.save(); g.letterSpacing = spacing + "px"; g.textAlign = "center"; g.fillText(text, x + spacing / 2, y); g.restore();
}
function star(g, x, y, r, n = 5, inner = 0.42, rot = 0) { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = rot - Math.PI / 2 + (i * Math.PI) / n, q = i % 2 ? r * inner : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); }
function hatch(g, pts, width) { // an engraver's line: pts [[x, y]], width(t, x, y) = thickness there
  g.beginPath(); const L = [], R = [];
  pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = Math.max(0, width(i / (pts.length - 1), p[0], p[1])) / 2; const nx = (-(b[1] - a[1]) / d) * w, ny = ((b[0] - a[0]) / d) * w; L.push([p[0] + nx, p[1] + ny]); R.push([p[0] - nx, p[1] - ny]); });
  [...L, ...R.reverse()].forEach((p) => g.lineTo(...p)); g.closePath(); g.fill();
}
const line = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

// paint(): returns { color: ctx, height: ctx|null }; pixel(x, y, rgb, h) -> [rgb, rough, height]
function produce(W, H, paint, pixel, strength = 3) {
  const mode = document.documentElement.dataset.mode || "c";
  const fonts = ["400 40px Fell", "italic 400 40px Fell", "400 40px 'Fell Double'", "400 40px 'Alegreya Sans'", "700 40px 'Alegreya Sans'", "900 40px 'Alegreya Sans'"];
  const done = Promise.all(fonts.map((f) => document.fonts.load(f))).then(() => {
    const layers = paint(W, H);
    const c = layers.color.getImageData(0, 0, W, H).data, hs = layers.height && layers.height.getImageData(0, 0, W, H).data;
    const out = layer(W, H), img = out.createImageData(W, H), o = img.data, hh = new Float32Array(W * H);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const k = i * 4, [rgb, ro, h] = pixel(x, y, [c[k] / 255, c[k + 1] / 255, c[k + 2] / 255], hs ? hs[k] / 255 : 0, layers, i);
      hh[i] = h; o[k + 3] = 255;
      if (mode === "c") { o[k] = clamp(rgb[0]) * 255; o[k + 1] = clamp(rgb[1]) * 255; o[k + 2] = clamp(rgb[2]) * 255; }
      else if (mode === "r") o[k] = o[k + 1] = o[k + 2] = clamp(ro) * 255;
    }
    if (mode === "n") for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const gx = (hh[y * W + Math.min(W - 1, x + 1)] - hh[y * W + Math.max(0, x - 1)]) * strength, gy = (hh[Math.max(0, y - 1) * W + x] - hh[Math.min(H - 1, y + 1) * W + x]) * strength;
      const l = Math.hypot(gx, gy, 1), k = i * 4; o[k] = (-gx / l / 2 + 0.5) * 255; o[k + 1] = (-gy / l / 2 + 0.5) * 255; o[k + 2] = (1 / l / 2 + 0.5) * 255;
    }
    out.putImageData(img, 0, 0); out.canvas.style.cssText = "position:absolute;left:0;top:0;width:" + W + "px;height:" + H + "px"; document.body.appendChild(out.canvas);
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  Object.defineProperty(document.fonts, "ready", { value: done }); // label.mjs waits for this
}
