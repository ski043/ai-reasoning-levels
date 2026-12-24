// Atlas for everything on and around the stove that is not metal: ruler, letter tiles, straw, matches, holly, sweets, plain paints.
const W = 2048, H = 2048, U = 2048 / 2.8, CM = U * 0.2;
const R = { // regions: x, y, w, h (props/stove.py has the same table)
  under: [0, 0, 2048, 402], top: [0, 406, 2048, 402], edge: [0, 812, 2048, 76], tiles: [0, 896, 1536, 256], maple: [1544, 896, 504, 256],
  straw: [0, 1160, 1320, 512], candy: [1330, 1160, 256, 256], paper: [1594, 1160, 256, 256], leaf: [1330, 1424, 256, 512], button: [0, 1684, 360, 176], velvet: [0, 1868, 360, 176], candle: [1858, 1160, 186, 256], lacquer: [1330, 1942, 714, 102], match: [370, 1684, 940, 360],
};
const SW = { head: ["#8d1a18", 0.62], berry: ["#b3161c", 0.24], char: ["#15100d", 0.92], wax: ["#f1e3c3", 0.42], nut: ["#96602f", 0.42], stem: ["#55602f", 0.7], string: ["#d9c498", 0.9], paint: ["#1f4a35", 0.45], cream: ["#ece0c6", 0.6], tallow: ["#b9874c", 0.4], horn: ["#3a1c10", 0.25] };
Object.keys(SW).forEach((k, i) => (R[k] = [1594 + (i % 3) * 128, 1424 + Math.floor(i / 3) * 128, 120, 120]));
const box = (g, k) => { g.save(); const [x, y, w, h] = R[k]; g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); return R[k]; };

const G = { t: [0.8, [[0.35, 1.7], [0.35, 0.2], [0.55, 0], [0.75, 0.08]], [[0.02, 1.08], [0.74, 1.14]]], h: [0.85, [[0.1, 1.8], [0.1, 0]], [[0.1, 0.6], [0.35, 1], [0.62, 0.85], [0.66, 0]]], i: [0.4, [[0.2, 1], [0.2, 0]], [[0.2, 1.42], [0.24, 1.5]]], s: [0.78, [[0.62, 0.85], [0.35, 1.02], [0.1, 0.8], [0.3, 0.55], [0.58, 0.35], [0.4, 0.02], [0.05, 0.12]]], r: [0.62, [[0.1, 1], [0.1, 0]], [[0.1, 0.6], [0.3, 0.95], [0.58, 0.98]]], u: [0.82, [[0.08, 1], [0.1, 0.3], [0.3, 0], [0.55, 0.15], [0.62, 0.5]], [[0.64, 1], [0.64, 0]]], l: [0.38, [[0.15, 1.8], [0.17, 0]]], e: [0.8, [[0.08, 0.55], [0.62, 0.6], [0.5, 0.95], [0.25, 0.98], [0.06, 0.55], [0.2, 0.06], [0.45, 0], [0.68, 0.18]]], b: [0.82, [[0.1, 1.8], [0.1, 0]], [[0.1, 0.5], [0.35, 1], [0.65, 0.7], [0.6, 0.2], [0.3, -0.02], [0.1, 0.2]]], o: [0.82, [[0.4, 1], [0.1, 0.7], [0.14, 0.2], [0.42, 0], [0.68, 0.3], [0.62, 0.8], [0.36, 1.02]]], n: [0.82, [[0.1, 1], [0.1, 0]], [[0.1, 0.6], [0.35, 1], [0.6, 0.85], [0.64, 0]]], g: [0.88, [[0.62, 0.8], [0.35, 1], [0.08, 0.6], [0.2, 0.1], [0.45, 0.1], [0.62, 0.5]], [[0.66, 1], [0.64, -0.3], [0.4, -0.72], [0.08, -0.55]]], d: [0.88, [[0.6, 0.75], [0.35, 1], [0.08, 0.55], [0.25, 0], [0.5, 0.12], [0.62, 0.5]], [[0.66, 1.8], [0.64, 0]]], E: [1.0, [[0.78, 1.62], [0.12, 1.7]], [[0.12, 1.75], [0.1, -0.02]], [[0.06, 0.02], [0.82, 0.06]], [[0.1, 0.88], [0.62, 0.92]]], " ": [0.62] };
function scrawl(gs, text, x, y, s, seed) { // letters cut with the point of a compass
  const rnd = mul32(seed), j = (a) => (rnd() - 0.5) * a; let px = x;
  for (const ch of text) {
    const [w, ...st] = G[ch], big = ch === "E" ? 1.25 : 1, dy = j(0.16), sl = 0.1 + j(0.12);
    for (const p of st) for (let pass = 0; pass < 3; pass++) {
      const q = p.map(([a, b]) => [px + (a + b * sl + j(0.05)) * s * big, y - (b + dy + j(0.05)) * s * big]);
      for (const [g, col, lw, ox, oy] of gs) { g.strokeStyle = col; g.lineWidth = lw * (0.7 + rnd() * 0.6); g.lineCap = "round"; g.lineJoin = "round"; g.beginPath(); g.moveTo(q[0][0] + ox, q[0][1] + oy); for (let i = 1; i < q.length - 1; i++) g.quadraticCurveTo(q[i][0] + ox, q[i][1] + oy, (q[i][0] + q[i + 1][0]) / 2 + ox, (q[i][1] + q[i + 1][1]) / 2 + oy); g.lineTo(q.at(-1)[0] + ox, q.at(-1)[1] + oy); g.stroke(); }
    }
    px += (w + 0.16 + j(0.08)) * s * big;
  }
  return px;
}

function paint() {
  const g = layer(W, H, "#777"), e = layer(W, H, "#808080"), ink = "#22130c";
  const wood = (k) => { box(g, k); g.fillStyle = "#fff"; g.fillRect(0, 0, 2048, 512); g.restore(); };
  ["under", "top", "edge", "tiles", "maple", "match"].forEach(wood); // tinted per pixel below
  // ruler, side that looks down (first row = front edge)
  for (const k of ["under", "top"]) {
    box(g, k); g.fillStyle = ink; g.textAlign = "center"; g.textBaseline = "middle";
    if (k === "under") {
      for (let i = 0; i <= 140; i++) { const l = i % 10 ? (i % 5 ? 32 : 46) : 62; g.fillRect((i * CM) / 10 - (i % 10 ? 1.4 : 2), 0, i % 10 ? 2.8 : 4, l); }
      g.font = "700 66px 'Alegreya Sans'"; for (let i = 1; i <= 13; i++) g.fillText(i, i * CM, 100);
      g.font = "400 34px 'Fell Double'"; g.fillRect(0, 148, W, 2.5);
      spaced(g, "CENTIMETRES", 250, 372, 5); spaced(g, "WARRANTED STRAIGHT", 1600, 372, 5);
      star(g, 1310, 369, 13); g.fill();
    } else {
      const IN = U * 0.508; for (let i = 0; i <= 88; i++) { const l = i % 16 ? (i % 8 ? (i % 4 ? 26 : 38) : 52) : 70; g.fillRect((i * IN) / 16 - 1.6, 402 - l, 3.2, l); }
      g.font = "700 74px 'Alegreya Sans'"; for (let i = 1; i <= 5; i++) g.fillText(i, i * IN - 34, 300);
      g.font = "400 40px 'Fell Double'"; spaced(g, "WARRANTED STRAIGHT", 1100, 90, 8); spaced(g, "INCHES", 260, 90, 8);
    }
    g.restore();
  }
  box(g, "under"); box(e, "under"); g.save(); g.rotate(-0.012); e.save(); e.rotate(-0.012);
  const end = scrawl([[g, "rgba(255,236,170,.55)", 3.2, 1.8, 2.2], [g, "#2a140a", 5.2, 0, 0], [e, "#000", 5.5, 0, 0]], "this ruler belongs to Edith", 300, 282, 60, 7);
  const rr = mul32(3); for (let p = 0; p < 3; p++) for (const [c, col, lw] of [[g, "#3a2210", 2.6], [e, "#000", 3]]) { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(end - 312, 312 + p * 2); c.quadraticCurveTo(end - 150, 303 + rr() * 9, end + 4, 309 + rr() * 6); c.stroke(); }
  g.restore(); e.restore(); g.restore(); e.restore();
  box(g, "edge"); g.fillStyle = ink; for (let i = 0; i <= 140; i++) g.fillRect((i * CM) / 10 - (i % 10 ? 1.4 : 2), 0, i % 10 ? 2.8 : 4, i % 5 ? 0 : 76); g.restore();
  // letter tiles
  [["R", 2], ["O", 1], ["O", 1], ["M", 3], ["5", 5], ["1", 1]].forEach(([c, v], i) => {
    for (const [q, col] of [[g, "#2b160c"], [e, "#101010"]]) { q.save(); q.translate(i * 256, 896); q.beginPath(); q.rect(0, 0, 256, 256); q.clip(); q.fillStyle = col; q.textAlign = "center"; q.textBaseline = "alphabetic"; q.lineWidth = 4; q.strokeStyle = col; const dig = /\d/.test(c); q.font = `400 ${dig ? (c === "5" ? 250 : 330) : 206}px 'Fell Double'`; const m = q.measureText(c), y = dig ? 118 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 : 192; q.fillText(c, 122, y); q.strokeText(c, 122, y); q.font = "700 52px 'Alegreya Sans'"; q.fillText(v, 222, 234); q.restore(); }
  });
  // straw: x runs along it, y once around
  { const [, , w, h] = box(g, "straw"); g.fillStyle = "#f6ecd8"; g.fillRect(0, 0, w, h); const P = 256; g.fillStyle = "#a81a1f"; for (let k = -3; k < w / P + 3; k++) { g.beginPath(); g.moveTo(k * P, 0); g.lineTo(k * P + P * 0.5, 0); g.lineTo(k * P + P * 0.5 + 2 * P, h); g.lineTo(k * P + 2 * P, h); g.closePath(); g.fill(); } g.restore();
    box(e, "straw"); for (const [o, c] of [[0, "#5a5a5a"], [6, "#a0a0a0"]]) { e.strokeStyle = c; e.lineWidth = 5; for (let k = -6; k < 12; k++) { e.beginPath(); e.moveTo(k * 512 + 40 + o, 0); e.lineTo(k * 512 + 40 + o + 1024, h); e.stroke(); } } e.restore(); }
  { box(g, "candy"); g.fillStyle = "#f7ecdc"; g.fillRect(0, 0, 256, 256); g.fillStyle = "#b01a20"; for (let k = -5; k < 5; k++) for (const [o, w] of [[0, 52], [74, 10], [94, 10]]) { g.beginPath(); g.moveTo(k * 128 + o, 0); g.lineTo(k * 128 + o + w, 0); g.lineTo(k * 128 + o + w + 256, 256); g.lineTo(k * 128 + o + 256, 256); g.closePath(); g.fill(); } g.restore(); }
  { box(g, "candle"); g.fillStyle = "#f3ead6"; g.fillRect(0, 0, 186, 256); g.fillStyle = "#2c6a4a"; for (let k = -5; k < 6; k++) { g.beginPath(); g.moveTo(k * 62, 0); g.lineTo(k * 62 + 22, 0); g.lineTo(k * 62 + 22 + 186, 256); g.lineTo(k * 62 + 186, 256); g.closePath(); g.fill(); } g.restore(); }
  { box(g, "paper"); g.fillStyle = "#c9a878"; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 25; i++) { g.fillStyle = i % 2 ? "#8f191f" : "#24523b"; star(g, (i % 5) * 51 + 26, Math.floor(i / 5) * 51 + 26, 13, 5, 0.42, i); g.fill(); } g.restore(); }
  { box(g, "leaf"); g.fillStyle = "#33703a"; g.fillRect(0, 0, 256, 512); g.strokeStyle = "#a9c47c"; g.lineCap = "round"; g.lineWidth = 7; g.beginPath(); g.moveTo(128, 512); g.lineTo(128, 6); g.stroke(); g.lineWidth = 2.6; for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(128, 470 - i * 50); g.quadraticCurveTo(128 + s * 60, 440 - i * 50, 128 + s * 116, 380 - i * 50); g.stroke(); } g.restore();
    box(e, "leaf"); e.strokeStyle = "#303030"; e.lineWidth = 9; e.beginPath(); e.moveTo(128, 512); e.lineTo(128, 6); e.stroke(); e.lineWidth = 4; e.strokeStyle = "#505050"; for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { e.beginPath(); e.moveTo(128, 470 - i * 50); e.quadraticCurveTo(128 + s * 60, 440 - i * 50, 128 + s * 116, 380 - i * 50); e.stroke(); } e.restore(); }
  for (const k in SW) { box(g, k); g.fillStyle = SW[k][0]; g.fillRect(0, 0, 120, 120); g.restore(); }
  return { color: g, height: e };
}

const YEL = [hex("#b0711f"), hex("#d99a34"), hex("#eebb55")], MAP = [hex("#c08d57"), hex("#dcb27c"), hex("#efd2a3")], MAT = [hex("#cfa673"), hex("#e6c697"), hex("#f3deb8")];
const ramp3 = (p, t) => { t = clamp(t) * 2; return t < 1 ? mix3(p[0], p[1], t) : mix3(p[1], p[2], t - 1); };
function grain(x, y, s, rings) { const w = fbm(x / 420, y / 90, s, 3) * 3.2 + fbm(x / 90, y / 14, s + 5, 3) * 0.3; const ring = Math.sin((y / 60) * rings + w * 5) * 0.5 + 0.5, fib = fbm(x / 60, y / 1.7, s + 9, 3), pore = smooth(fbm(x / 26, y / 1.5, s + 17, 2), 0.74, 0.86); return [0.32 + ring * 0.26 + fib * 0.40 - pore * 0.35, fib, pore]; }
const hit = (k, x, y) => { const q = R[k]; return x >= q[0] - 4 && x < q[0] + q[2] + 4 && y >= q[1] - 4 && y < q[1] + q[3] + 4; };
const KEYS = Object.keys(R);
function pixel(x, y, c, h) {
  const k = KEYS.find((q) => hit(q, x, y)), fine = fbm(x / 7, y / 7, 2, 3), low = fbm(x / 90, y / 90, 3, 4); let hh = (h - 0.5) * 2, ro = 0.6;
  if (!k) return [c, 0.7, 0];
  const [rx, ry, rw, rh] = R[k], lx = x - rx, ly = y - ry;
  if (k === "under" || k === "top" || k === "edge") {
    const [t, f, p] = grain(x, y, k === "edge" ? 11 : k === "top" ? 21 : 31, 1.0), w = ramp3(YEL, t + (low - 0.5) * 0.3);
    const wear = smooth(fbm(x / 34, y / 12, 61, 4), 0.62, 0.78) * smooth(-Math.min(ly, rh - ly), -46, 0) * (k === "edge" ? 0.5 : 0.9), blot = smooth(fbm(x / 70, y / 60, 71, 4), 0.70, 0.80) * 0.8 * (k === "under" ? 1 : 0.6);
    let rgb = c.map((v, i) => v * w[i]); rgb = mix3(rgb, [0.80, 0.66, 0.46].map((v) => v * (0.7 + f * 0.4)), wear * 0.75); rgb = mix3(rgb, hex("#1f2b52"), blot * 0.55 * (ly > 150 ? 1 : 0.0));
    const cut = clamp(-hh); return [rgb.map((v) => v * (0.92 + fine * 0.14)), 0.30 + low * 0.16 + wear * 0.4 + p * 0.1 + cut * 0.4, hh * 2.2 + f * 0.22 - p * 0.5 - wear * 0.4];
  }
  if (k === "tiles" || k === "maple") { const n = k === "tiles" ? Math.floor(lx / 256) : 7, [t, f, p] = grain(x + n * 900, y + n * 333, 41 + n, 0.7), w = ramp3(MAP, t + 0.12 + (hash(n, 3, 5) - 0.5) * 0.22); let rgb = c.map((v, i) => v * w[i]); const ex = k === "tiles" ? Math.min(lx % 256, 256 - (lx % 256), ly, rh - ly) : 99, dirt = smooth(-ex, -16, 0) * 0.28; return [rgb.map((v) => v * (1 - dirt) * (0.94 + fine * 0.1)), 0.42 + f * 0.12, hh * 3.2 + f * 0.25 - p * 0.4]; }
  if (k === "match") { // six matches, 60 px each: x runs from the head end (0) to the other end
    const n = Math.floor(ly / 60), [t, f, p] = grain(x + n * 700, y + n * 91, 81 + n, 0.5), w = ramp3(MAT, t + 0.1), u = lx / rw, nn = fbm(x / 26, y / 9 + n * 9, 88, 4), lim = [-1, -1, 0.16, 0.42, 0.8, 0.09][n], burn = smooth(lim + (nn - 0.5) * 0.3 - u, -0.015, 0.05), toast = smooth(lim + 0.14 + (nn - 0.5) * 0.3 - u, -0.08, 0.14) * (lim > 0 ? 1 : 0);
    let rgb = mix3(w, hex("#5a3114"), toast * 0.85); const crack = smooth(fbm(x / 16, y / 16, 95, 3), 0.55, 0.62); rgb = mix3(rgb, mix3(hex("#0d0a09"), hex("#4a4440"), crack * 0.75), burn); return [rgb, 0.7 + burn * 0.22, f * 0.5 - p * 0.6 + burn * crack * 1.3]; }
  if (k === "straw") { const s = 1 - lx / rw, scorch = smooth(1 - lx / 150 + (low - 0.5) * 0.9, 0.25, 1), fib = fbm(x / 22, y / 3, 7, 3), stain = smooth(low, 0.55, 0.75) * 0.10; let rgb = c.map((v, i) => v * (0.93 + fib * 0.09) * (1 - stain * (i + 1) * 0.6)); rgb = mix3(rgb, hex("#4a2a14"), scorch * 0.55); return [rgb, 0.72 + fib * 0.1, hh * 1.2 + fib * 0.35]; }
  if (k === "leaf") { const d = Math.abs(lx - 128) / 128; const rgb = c.map((v, i) => v * (0.72 + low * 0.6) * (1 - d * 0.15)); const edge = smooth(d, 0.72, 0.96) * 0.35; return [mix3(rgb, hex("#a9a861"), edge), 0.26 + fine * 0.1, hh * 2 + low * 2.4]; }
  if (k === "button") { const n = fbm(x / 60, y / 20, 14, 5), rgb = mix3(hex("#1d0f0a"), hex("#6e3a1c"), smooth(n, 0.35, 0.8)); return [rgb, 0.22 + fine * 0.08, fine * 0.1]; }
  if (k === "velvet") { // once around (300 px per unit) by the profile (580 px per unit): crushed pile, darker where it is brushed the other way
    const nap = fbm(x / 2, y / 4, 13, 2), brush = fbm(x / 34 + fbm(x / 60, y / 60, 3, 2) * 3, y / 70, 17, 3), lit = smooth(brush, 0.35, 0.68); return [mix3(hex("#8f0f1b"), hex("#b81826"), lit).map((v) => v * (0.80 + nap * 0.4)), 0.92, nap * 1.6]; }
  if (k === "candy" || k === "candle") return [c.map((v) => v * (0.95 + fine * 0.07)), 0.2 + fine * 0.1, fine * 0.12];
  if (k === "paper") return [c.map((v) => v * (0.86 + low * 0.24)), 0.72, low * 1.5 + fine * 0.3];
  if (k === "lacquer") { // inside of the door: gold-lacquered tinplate; x = upwards (0.78 units), y = across (0.7 units), so noise is squeezed to match
    const nx = lx / 714 * 0.78, ny = ly / 102 * 0.70, n = fbm(nx * 6, ny * 6, 3, 5), n2 = fbm(nx * 30, ny * 30, 4, 3), smoke = smooth(nx * 1.1 + n * 0.8, 0.55, 1.25), e = Math.min(ly / 102, 1 - ly / 102, lx / 714), wear = smooth(0.06 - e + (n2 - 0.5) * 0.12, 0, 0.05);
    let rgb = mix3(hex("#b08a4c"), hex("#8f6c3a"), smooth(n, 0.35, 0.7)); rgb = mix3(rgb, hex("#1a120d"), smoke * 0.85); rgb = mix3(rgb, hex("#7a4220"), wear * 0.7); return [rgb.map((v) => v * (0.94 + n2 * 0.12)), 0.30 + smoke * 0.4 + wear * 0.35, n2 * 0.1]; }
  // plain paints
  let v = 0.84 + low * 0.2 + fine * 0.14; ro = SW[k][1] + (fine - 0.5) * 0.12; hh = fine * (ro > 0.55 ? 1.2 : 0.15); let rgb = c.map((q) => q * v);
  if (k === "nut") { const st = fbm(x / 5, y / 90, 23, 3); rgb = c.map((q) => q * (0.55 + st * 0.95)); hh = st * 0.6; }
  if (k === "string") { const tw = Math.sin((lx + ly * 1.4) * 0.35); rgb = c.map((q) => q * (0.82 + tw * 0.14)); hh = tw * 1.2; }
  if (k === "head") { const cr = fbm(x / 9, y / 9, 29, 3); rgb = c.map((q) => q * (0.62 + cr * 0.75)); hh = cr * 1.6; }
  return [rgb, ro, hh];
}
produce(W, H, paint, pixel, 0.9);
