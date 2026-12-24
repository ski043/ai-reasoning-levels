// Atlas for struck and engraved metal: two sides of a copper coin (512 px each), a gold wedding band, a thimble.
const W = 1024, H = 1024;
const RING = [0, 520, 1024, 96], THIM = [0, 624, 1024, 330], PLAIN = [0, 962, 500, 62], PLAIN2 = [512, 962, 512, 62];
function blurred(draw, b) { const t = layer(W, H); t.filter = `blur(${b}px)`; draw(t); return t.canvas; }
function paint() {
  const e = layer(W, H, "#000"); // height: black = field of the coin
  const add = (draw, b, a = 1) => { e.save(); e.globalAlpha = a; e.globalCompositeOperation = "lighter"; e.drawImage(blurred(draw, b), 0, 0); e.restore(); };
  const both = (f) => (g) => { g.fillStyle = g.strokeStyle = "#fff"; g.lineCap = "round"; g.lineJoin = "round"; f(g, 256, 256); f(g, 768, 256); };
  add(both((g, x, y) => { g.lineWidth = 15; g.beginPath(); g.arc(x, y, 243, 0, 7); g.stroke(); }), 1.5, 0.95);
  add(both((g, x, y) => { for (let i = 0; i < 84; i++) { const a = (i / 84) * Math.PI * 2; g.beginPath(); g.arc(x + Math.cos(a) * 224, y + Math.sin(a) * 224, 4.2, 0, 7); g.fill(); } }), 1.4, 0.7);
  // cat asleep, seen from above the hearth rug: body, haunch, tail around the front, head on its paws
  const cat = (f, b, a) => add((g) => { g.translate(256, 262); g.fillStyle = g.strokeStyle = "#fff"; g.lineCap = "round"; f(g); }, b, a);
  const body = (g, q = 0) => { g.beginPath(); g.moveTo(-60 + q, 62 - q); g.bezierCurveTo(-96, 10, -60, -62 + q, 22, -74 + q); g.bezierCurveTo(100, -84 + q, 134 - q, -20, 122 - q, 34); g.bezierCurveTo(112 - q, 78 - q, 60, 86 - q, 0, 82 - q); g.closePath(); g.fill(); };
  cat((g) => body(g), 2.2, 0.30); cat((g) => body(g, 22), 13, 0.24);
  cat((g) => { g.beginPath(); g.ellipse(70, 16, 48, 44, 0.2, 0, 7); g.fill(); }, 7, 0.16);
  cat((g) => { g.lineWidth = 26; g.beginPath(); g.moveTo(118, 34); g.bezierCurveTo(120, 92, 30, 96, -34, 84); g.stroke(); }, 2.4, 0.22);
  cat((g) => { g.beginPath(); g.ellipse(-68, 34, 50, 41, 0.08, 0, 7); g.fill(); for (const [x0, y0, x1, y1, x2, y2] of [[-114, 22, -110, -34, -74, -2], [-64, -2, -36, -34, -22, 20]]) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x2, y2); g.closePath(); g.fill(); } }, 1.8, 0.34);
  cat((g) => { g.beginPath(); g.ellipse(-68, 44, 27, 20, 0, 0, 7); g.fill(); }, 7, 0.16);
  // details cut into the relief
  const cut = (draw, b, a) => { e.save(); e.globalAlpha = a; e.globalCompositeOperation = "destination-out"; e.drawImage(blurred(draw, b), 0, 0); e.restore(); e.save(); e.globalCompositeOperation = "destination-over"; e.fillStyle = "#000"; e.fillRect(0, 0, W, H); e.restore(); };
  cut((g) => { g.translate(250, 274); g.strokeStyle = "#fff"; g.lineCap = "round"; g.lineWidth = 4.5; g.save(); g.lineWidth = 4; g.beginPath(); g.ellipse(-62, 22, 52, 43, 0.08, -1.0, 1.0); g.stroke(); g.restore(); for (const [x, y] of [[-84, 18], [-46, 22]]) { g.beginPath(); g.arc(x, y - 6, 10, 0.4, 2.7); g.stroke(); } g.beginPath(); g.arc(-73, 38, 7, 0, 2.6); g.stroke(); g.beginPath(); g.arc(-59, 38, 7, 0.4, 3.1); g.stroke(); g.lineWidth = 2.6; for (const s of [-1, 0, 1]) { g.beginPath(); g.moveTo(-88, 36 + s * 5); g.lineTo(-116, 34 + s * 11); g.stroke(); g.beginPath(); g.moveTo(-42, 38 + s * 5); g.lineTo(-14, 38 + s * 11); g.stroke(); } g.lineWidth = 5; g.lineWidth = 4; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(-2 + i * 19, -78 + i * i * 1.6); g.quadraticCurveTo(-8 + i * 21, -58 + i * i * 1.5, 0 + i * 20, -40 + i * i * 1.2); g.stroke(); } g.beginPath(); g.arc(76, 16, 48, 3.3, 5.2); g.stroke(); }, 0.8, 0.75);
  add((g) => { g.fillStyle = "#fff"; g.font = "400 45px 'Fell Double'"; arcText(g, "LET SLEEPING CATS LIE", 256, 256, 176, 0, 5); g.font = "400 38px 'Fell Double'"; spaced(g, "ONE PENNY", 256, 408, 4); }, 1, 0.72);
  // grand hotel
  add((g) => { g.fillStyle = "#fff"; g.translate(768, 268); g.fillRect(-118, -30, 236, 104); g.fillRect(-52, -62, 104, 136); g.fillRect(-138, 74, 276, 13); g.fillRect(-150, 90, 300, 9); }, 1.6, 0.36);
  add((g) => { g.fillStyle = "#fff"; g.translate(768, 268); g.beginPath(); g.moveTo(-64, -62); g.lineTo(0, -98); g.lineTo(64, -62); g.closePath(); g.fill(); g.fillRect(-126, -40, 74, 11); g.fillRect(52, -40, 74, 11); g.fillRect(-2, -138, 4, 46); g.beginPath(); g.moveTo(3, -137); g.quadraticCurveTo(20, -146, 38, -134); g.lineTo(38, -114); g.quadraticCurveTo(20, -124, 3, -115); g.closePath(); g.fill(); for (const x of [-46, -28, 22, 40]) g.fillRect(x, -56, 7, 128); for (let i = 0; i < 4; i++) g.fillRect(-26 - i * 5, 73 + i * 7, 52 + i * 10, 6); }, 1.2, 0.4);
  cut((g) => { g.fillStyle = "#fff"; g.translate(768, 268); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { g.fillRect(s * (70 + i * 19) - 5.5, -20 + j * 31, 11, 19); } for (let j = 0; j < 3; j++) g.fillRect(-7, -48 + j * 31, 14, 20); g.beginPath(); g.arc(0, 48, 12, Math.PI, 0); g.lineTo(12, 74); g.lineTo(-12, 74); g.fill(); g.beginPath(); g.arc(0, -76, 7, 0, 7); g.fill(); }, 0.9, 0.85);
  add((g) => { g.fillStyle = "#fff"; g.font = "400 45px 'Fell Double'"; arcText(g, "GOOD FOR ONE NIGHT", 768, 256, 176, 0, 6); g.font = "400 34px 'Fell Double'"; spaced(g, "GRAND HOTEL", 768, 418, 2); }, 1, 0.72);
  // wedding band: milled edges and a running vine
  add((g) => { g.fillStyle = "#fff"; g.strokeStyle = "#fff"; g.translate(RING[0], RING[1]); for (let i = 0; i < 128; i++) for (const y of [9, 87]) { g.beginPath(); g.arc(i * 8 + 4, y, 3.4, 0, 7); g.fill(); } }, 0.8, 0.8);
  add((g) => { g.fillStyle = "#fff"; g.strokeStyle = "#fff"; g.translate(RING[0], RING[1]); g.lineWidth = 4; g.beginPath(); for (let x = -4; x <= 1028; x += 4) g.lineTo(x, 48 + Math.sin((x / 1024) * Math.PI * 2 * 8) * 12); g.stroke(); for (let i = 0; i < 16; i++) { const x = i * 64 + 32, s = i % 2 ? -1 : 1, y = 48 + s * 12; for (const a of [-0.9, 0, 0.9]) { g.save(); g.translate(x, y); g.rotate(s * Math.PI / 2 + a); g.beginPath(); g.ellipse(-17, 0, 11, 4.6, 0, 0, 7); g.fill(); g.restore(); } g.beginPath(); g.arc(x + 32, 48 + (i % 2 ? 14 : -14), 4.5, 0, 7); g.fill(); } }, 0.9, 0.75);
  // thimble: rows of dimples over a chased border
  add((g) => { g.fillStyle = "#fff"; g.fillRect(...THIM); }, 0.1, 0.6);
  cut((g) => { g.fillStyle = "#fff"; g.translate(THIM[0], THIM[1]); const n = 46, p = 1024 / n; for (let j = 0; j < 11; j++) for (let i = 0; i <= n; i++) { g.beginPath(); g.arc((i + (j % 2) / 2) * p, 14 + j * 19.4, 7.4, 0, 7); g.fill(); } for (let i = 0; i < 16; i++) { g.save(); g.translate(i * 64 + 32, 276); g.lineWidth = 4; g.strokeStyle = "#fff"; g.beginPath(); g.arc(0, 8, 24, Math.PI, 0); g.stroke(); g.beginPath(); g.arc(0, 8, 13, Math.PI, 0); g.stroke(); g.beginPath(); g.arc(32, -12, 4, 0, 7); g.fill(); g.restore(); } g.fillRect(0, 236, 1024, 4); g.fillRect(0, 294, 1024, 4); }, 1.6, 0.7);
  // cavities: a blurred copy of the relief, to know where dirt collects
  const b = layer(W, H, "#000"); b.filter = "blur(7px)"; b.drawImage(e.canvas, 0, 0); const cav = b.getImageData(0, 0, W, H).data;
  const s = layer(W, H, "#000"), rnd = mul32(9); for (let i = 0; i < 260; i++) { const x = rnd() * W, y = rnd() * H, a = rnd() * 7, l = 10 + rnd() * 70; s.strokeStyle = `rgba(255,255,255,${0.2 + rnd() * 0.6})`; s.lineWidth = 0.6 + rnd() * 0.9; s.beginPath(); s.moveTo(x, y); s.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); s.stroke(); }
  return { color: e, height: e, cav, scratch: s.getImageData(0, 0, W, H).data };
}
const COP = [hex("#3a1c10"), hex("#a85a32"), hex("#dc8f60"), hex("#ffc09a")], GOLD = [hex("#7a4c12"), hex("#dfa53f"), hex("#ffd98a")], BR = [hex("#4a3010"), hex("#b98a38"), hex("#ecc674")];
const rampN = (p, t) => { t = clamp(t, 0, 0.9999) * (p.length - 1); const i = Math.floor(t); return mix3(p[i], p[i + 1], t - i); };
function pixel(x, y, c, h, L, i) {
  const cv = L.cav[i * 4] / 255, low = fbm(x / 70, y / 70, 5, 4), fine = fbm(x / 6, y / 6, 7, 3), hi = h - cv, sc = L.scratch[i * 4] / 255; let rgb, ro;
  if (y < 516) { rgb = rampN(COP, 0.36 + hi * 1.7 + h * 0.28 + (low - 0.5) * 0.75 + (fine - 0.5) * 0.12 + sc * 0.12); const green = smooth(low + cv * 0.3 - h * 0.3, 0.66, 0.84) * 0.32; rgb = mix3(rgb, hex("#4d6a55"), green); ro = 0.42 - hi * 0.4 + (low - 0.5) * 0.3 + green * 0.6; }
  else if (y < 620) { rgb = rampN(GOLD, 0.62 + hi * 1.1 + (fine - 0.5) * 0.06); ro = 0.16 + clamp(-hi) * 0.8 + fine * 0.06; }
  else if (y < 958) { rgb = rampN(BR, 0.55 + hi * 1.0 + (low - 0.5) * 0.6); ro = 0.28 + clamp(-hi) * 0.7 + (low - 0.5) * 0.3; }
  else if (x < 768) { rgb = rampN(x < 506 ? GOLD : COP, 0.6 + (low - 0.5) * 0.3); ro = x < 506 ? 0.15 : 0.35 + low * 0.1; }
  else { rgb = mix3(hex("#2c2622"), hex("#5a4a3c"), low); ro = 0.30 + low * 0.2; }
  return [rgb, clamp(ro, 0.12, 0.9), h * 5 - sc * 0.25 + fine * 0.12];
}
produce(W, H, paint, pixel, 1.0);
