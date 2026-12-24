// The lobby wallpaper: a big two-tone damask, half-drop repeat, 1024 x 1332 px = 5 x 6.5 units.
const W = 1024, H = 1332, P = window.PAL;
const c = document.createElement("canvas"); c.width = W; c.height = H; c.style.display = "block"; document.body.appendChild(c);
const g = c.getContext("2d"); g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
const bez = (a, b, d, e, t) => { const s = 1 - t; return s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * d + t * t * t * e; };
// an acanthus leaf along a cubic curve, with lobes on both sides and a cut midrib
function leaf(pts, width, lobes, col, vein = true) {
  const P0 = (t) => [bez(...pts.map((p) => p[0]), t), bez(...pts.map((p) => p[1]), t)];
  const side = (s) => { const out = []; const n = 90;
    for (let i = 0; i <= n; i++) { const t = i / n, [x, y] = P0(t), [x2, y2] = P0(Math.min(1, t + 0.004)), [x1, y1] = P0(Math.max(0, t - 0.004));
      const l = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / l, ny = (x2 - x1) / l, tx = (x2 - x1) / l, ty = (y2 - y1) / l;
      const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.8) * width, k = (t * lobes) % 1;
      const w = env * (0.42 + 0.58 * Math.pow(Math.sin(Math.PI * Math.min(1, k * 0.94 + 0.03)), 0.7)), f = env * 0.32 * k;
      out.push([x + nx * w * s + tx * f, y + ny * w * s + ty * f]); }
    return out; };
  const a = side(1), b = side(-1).reverse();
  g.fillStyle = col; g.beginPath(); [...a, ...b].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
  if (vein) { g.strokeStyle = P.bg; g.lineWidth = Math.max(2.4, width * 0.07); g.lineCap = "round"; g.beginPath(); for (let i = 3; i <= 84; i++) { const [x, y] = P0(i / 90); i === 3 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); }
}
function half() {
  // ogee frame of two long leaves
  leaf([[0, 610], [150, 545], [330, 420], [428, 96]], 40, 9, P.fig);
  leaf([[0, -560], [130, -525], [300, -380], [424, -110]], 34, 8, P.fig);
  // big curling acanthus around the heart
  leaf([[8, 330], [150, 330], [280, 200], [176, 70]], 62, 6, P.fig);
  leaf([[8, 250], [70, 210], [250, 90], [214, -96]], 44, 6, P.fig2);
  leaf([[6, 420], [80, 450], [190, 440], [230, 330]], 34, 5, P.fig2);
  leaf([[4, -120], [60, -210], [210, -190], [196, -320]], 46, 5, P.fig);
  leaf([[2, -190], [30, -300], [90, -340], [62, -440]], 34, 4, P.fig2);
  // two tails that curl under the bell
  g.strokeStyle = P.fig; g.lineWidth = 9; g.lineCap = "round"; g.beginPath(); g.moveTo(8, 118); g.bezierCurveTo(60, 190, 150, 170, 128, 112); g.bezierCurveTo(116, 84, 84, 100, 96, 122); g.stroke();
  g.fillStyle = P.fig2; for (let i = 0; i < 7; i++) { const a = -0.2 - i * 0.22; g.beginPath(); g.arc(Math.cos(a) * 150, Math.sin(a) * 175 - 10, 6.5 - i * 0.4, 0, 7); g.fill(); }
}
function motif(x, y) {
  g.save(); g.translate(x, y);
  half(); g.save(); g.scale(-1, 1); half(); g.restore();
  g.fillStyle = P.bg; g.beginPath(); g.ellipse(0, -10, 92, 128, 0, 0, 7); g.fill();
  g.fillStyle = P.fig; g.beginPath(); // the bell of the house
  g.moveTo(0, -112); g.bezierCurveTo(44, -112, 56, -66, 60, -10); g.bezierCurveTo(62, 28, 76, 46, 90, 62); g.lineTo(-90, 62); g.bezierCurveTo(-76, 46, -62, 28, -60, -10); g.bezierCurveTo(-56, -66, -44, -112, 0, -112); g.fill();
  g.beginPath(); g.arc(0, 88, 16, 0, 7); g.fill(); g.beginPath(); g.arc(0, -124, 13, 0, 7); g.fill();
  g.strokeStyle = P.bg; g.lineWidth = 5; for (const d of [0, 15]) { g.beginPath(); g.moveTo(-64, 18 + d); g.quadraticCurveTo(0, 40 + d, 64, 18 + d); g.stroke(); }
  g.fillStyle = P.fig2; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(0, -468 - i * 26, 15 - i * 2.4, 11 - i * 1.2, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(0, 440 + i * 26, 15 - i * 2.4, 11 - i * 1.2, 0, 0, 7); g.fill(); }
  g.restore();
}
for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) { motif(W / 2 + dx * W, H / 2 + dy * H); motif(dx * W, dy * H); }
// woven ground: hairline ribs
g.globalAlpha = P.rib; g.fillStyle = "#000"; for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1.5);
