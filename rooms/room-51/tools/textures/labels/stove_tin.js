// "Old Mother Hush's drinking cocoa": the lithographed wrap of the stove. 2048 px = once around (seam at x = 0), 501.5 px per unit.
const W = 2048, H = 1024, U = 501.5, PITCH = W / 5, BODY = 712;
const zy = (z) => (1.54 - z) * U; // height above the floor -> pixel row
const AW = 0.35 * U, ATOP = zy(1.2), ABOT = zy(0.42); // the printed arch, which is also the outline of the fire opening

function arch(g, cx, grow = 0) { const r = AW + grow, cy = ATOP + AW; g.beginPath(); g.moveTo(cx - r, ABOT + grow); g.lineTo(cx - r, cy); g.arc(cx, cy, r, Math.PI, 0); g.lineTo(cx + r, ABOT + grow); g.closePath(); }

function cup(g, x, y, s) {
  g.save(); g.translate(x, y); g.scale(s, s);
  // glory of rays behind the cup
  g.fillStyle = "rgba(180,125,50,.55)";
  for (let i = 0; i < 90; i++) { const a = (i / 90) * Math.PI * 2, r0 = 62 + (i % 2) * 12 + (i % 6 ? 0 : -8), r1 = i % 2 ? 210 : 235; hatch(g, line(6, (t) => [Math.cos(a) * lerp(r0, r1, t), -8 + Math.sin(a) * lerp(r0, r1, t)]), (t) => 0.7 + t * 2.0); }
  const rimY = -2, rx = 84, ry = 17, cream = C.cream;
  const half = (t) => lerp(rx, 30, Math.pow(t, 2.1)) - Math.sin(t * Math.PI) * 2, yy = (t) => rimY + t * 88, er = (t) => lerp(ry, 7, t);
  // saucer
  g.fillStyle = cream; g.strokeStyle = C.ink; g.lineWidth = 2.2;
  g.beginPath(); g.ellipse(0, 94, 122, 21, 0, 0, 7); g.fill(); g.stroke();
  g.beginPath(); g.ellipse(0, 99, 116, 20, 0, 0.05, Math.PI - 0.05); g.stroke();
  g.fillStyle = C.ink;
  g.save(); g.beginPath(); g.ellipse(0, 94, 120, 19.5, 0, 0, 7); g.clip();
  for (let k = 0; k < 13; k++) { const q = 0.34 + k * 0.054; hatch(g, line(60, (t) => { const a = t * Math.PI * 2; return [Math.cos(a) * 122 * q, 94 + Math.sin(a) * 21 * q]; }), (t, px) => clamp(0.35 + (px / 120) * 1.9 + (k < 4 ? 0.9 : 0), 0.25, 2.2)); }
  g.restore();
  // handle
  g.lineWidth = 15; g.strokeStyle = C.ink; g.lineCap = "round"; const hnd = () => { g.beginPath(); g.moveTo(76, 14); g.bezierCurveTo(128, -8, 136, 48, 52, 62); g.stroke(); };
  hnd(); g.lineWidth = 10.5; g.strokeStyle = cream; hnd(); g.lineWidth = 2; g.strokeStyle = C.ink; g.save(); g.translate(1.5, 2.5); g.setLineDash([2, 2.4]); g.lineWidth = 4; hnd(); g.restore();
  // bowl
  g.beginPath(); line(30, (t) => g.lineTo(-half(t), yy(t))); line(20, (t) => g.lineTo(-half(1) + t * 2 * half(1), yy(1) + Math.sin(t * Math.PI) * er(1))); line(30, (t) => g.lineTo(half(1 - t), yy(1 - t))); g.closePath();
  g.fillStyle = cream; g.fill(); g.strokeStyle = C.ink; g.lineWidth = 2.6; g.stroke();
  g.fillStyle = C.ink;
  for (let k = 1; k < 24; k++) { const t = k / 24, w = half(t) - 1.5; hatch(g, line(50, (q) => { const a = Math.PI * (1 - q); return [Math.cos(a) * w, yy(t) + Math.sin(a) * er(t)]; }), (q, px) => { const n = px / w; return clamp(0.15 + smooth(n, -0.35, 1) * 3.0 + smooth(-n, 0.72, 1) * 1.6, 0, 3.1); }); }
  g.save(); g.globalAlpha = 0.9; for (let k = 0; k < 16; k++) { const a = 0.16 + k * 0.052; hatch(g, line(20, (t) => [Math.cos(a) * half(t), yy(t) + Math.sin(a) * er(t)]), (t) => 1.1 * smooth(1 - a / 1.05, 0, 0.5)); } g.restore();
  // star on the bowl, foot
  g.fillStyle = cream; star(g, -14, 46, 25); g.fill(); g.fillStyle = C.red; star(g, -14, 46, 20); g.fill(); g.strokeStyle = C.ink; g.lineWidth = 1.4; g.stroke();
  // rim and cocoa
  g.beginPath(); g.ellipse(0, rimY, rx, ry, 0, 0, 7); g.fillStyle = cream; g.fill(); g.strokeStyle = C.ink; g.lineWidth = 2.6; g.stroke();
  g.beginPath(); g.ellipse(0, rimY + 2, rx - 7, ry - 4, 0, 0, 7); g.fillStyle = "#5c2c17"; g.fill(); g.lineWidth = 1.2; g.stroke();
  g.fillStyle = "rgba(240,215,170,.75)"; for (let k = 0; k < 4; k++) hatch(g, line(20, (t) => { const a = Math.PI * (0.15 + 0.5 * t) + Math.PI; return [Math.cos(a) * (66 - k * 13), rimY + 2 + Math.sin(a) * (10 - k * 2.2)]; }), (t) => 1.3 * Math.sin(t * Math.PI));
  // steam that turns into stars
  g.fillStyle = C.ink;
  [[-30, 0, 62], [4, 1.3, 88], [34, 2.4, 58]].forEach(([sx, ph, h], j) => { for (let k = -2; k <= 2; k++) hatch(g, line(40, (t) => [sx + Math.sin(t * 5 + ph) * (4 + t * 11) + k * (3.4 - 2.6 * Math.pow(t, 1.5)) * 1.1, rimY - 6 - t * h]), (t) => (k ? 1.15 : 1.7) * Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI)); });
  [[-52, -74, 12], [-12, -92, 9], [22, -106, 14], [58, -72, 11], [-84, -40, 8], [88, -34, 8], [-32, -108, 6], [47, -101, 6], [-104, 14, 6], [112, -2, 5]].forEach(([a, b, r], i) => { star(g, a, b, r, 5, 0.42, i * 0.5); g.fillStyle = C.gold; g.fill(); g.strokeStyle = C.ink; g.lineWidth = 1.3; g.stroke(); });
  g.restore();
}

function sprig(g, x, y, a, s) { g.save(); g.translate(x, y); g.rotate(a); g.scale(s, s); g.lineWidth = 2; g.strokeStyle = g.fillStyle; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(24, -8, 52, 4); g.stroke(); for (let i = 0; i < 5; i++) for (const sd of [-1, 1]) { const px = 8 + i * 10, py = -5 + Math.pow((i - 2) / 3, 2) * 4; g.save(); g.translate(px, py); g.rotate(sd * 0.9); g.beginPath(); g.ellipse(7, 0, 7.5 - i * 0.6, 3, 0, 0, 7); g.fill(); g.restore(); } g.restore(); }

function ribbon(g, cx, y, w, h, text, size) {
  g.save(); g.translate(cx, y);
  const bow = (x) => -7 * (1 - Math.pow(x / (w / 2), 2));
  for (const s of [-1, 1]) { g.fillStyle = C.redDark; g.beginPath(); g.moveTo(s * (w / 2 - 22), -h / 2 + 9); g.lineTo(s * (w / 2 + 20), -h / 2 + 10); g.lineTo(s * (w / 2 + 8), 10); g.lineTo(s * (w / 2 + 20), h / 2 + 10); g.lineTo(s * (w / 2 - 22), h / 2 + 9); g.closePath(); g.fill(); g.strokeStyle = C.gold; g.lineWidth = 2; g.stroke(); }
  g.beginPath(); line(24, (t) => g.lineTo(-w / 2 + w * t, -h / 2 + bow(-w / 2 + w * t))); line(24, (t) => g.lineTo(w / 2 - w * t, h / 2 + bow(w / 2 - w * t))); g.closePath();
  g.fillStyle = C.red; g.fill(); g.strokeStyle = C.goldLight; g.lineWidth = 3; g.stroke();
  g.font = `400 ${size}px 'Fell Double'`; g.fillStyle = C.cream; g.textAlign = "center"; g.textBaseline = "middle";
  const ws = [...text].map((c) => g.measureText(c).width + 1.6), tot = ws.reduce((a, b) => a + b, 0); let x = -tot / 2;
  [...text].forEach((c, i) => { x += ws[i] / 2; g.save(); g.translate(x, bow(x) + 2); g.rotate((14 * x) / (w * w / 4) * 1); g.fillText(c, 0, 0); g.restore(); x += ws[i] / 2; });
  g.restore();
}

function paint() {
  const g = layer(W, H, C.choc), e = layer(W, H, "#000"); // e: embossed height
  // fine engine-turned ground
  g.strokeStyle = "rgba(214,160,88,.13)"; g.lineWidth = 1.2;
  for (let k = -80; k < W / 13; k++) { g.beginPath(); line(60, (t) => g.lineTo(k * 13 + t * 200 + Math.sin(t * 40) * 3, t * BODY)); g.stroke(); g.beginPath(); line(60, (t) => g.lineTo(k * 13 + 200 - t * 200 + Math.sin(t * 40) * 3, t * BODY)); g.stroke(); }
  const band = (y0, y1, col) => { g.fillStyle = col; g.fillRect(0, y0, W, y1 - y0); };
  const rule = (y, h, col = C.gold) => { band(y, y + h, col); if (h > 4) { band(y + 1, y + 2.5, C.goldLight); e.fillStyle = "#fff"; e.fillRect(0, y, W, h); } };
  const T0 = 34, T1 = 98, B0 = 622, B1 = 678;
  band(0, BODY, "rgba(0,0,0,0)"); band(0, 24, C.choc2);
  band(T0, T1, C.red); rule(T0 - 9, 9); rule(T1, 9); rule(T1 + 13, 2.5); rule(T0 + 5, 2, "#d9a95a"); rule(T1 - 7, 2, "#d9a95a");
  band(B0, B1, C.red); rule(B0 - 9, 9); rule(B0 - 15, 2.5); rule(B1, 9); rule(B0 + 5, 2, "#d9a95a"); rule(B1 - 7, 2, "#d9a95a");
  const top = ["FOR LONG EVENINGS", "DRINKING COCOA", "OLD MOTHER HUSH’S", "DRINKING COCOA", "OLD MOTHER HUSH’S"], bot = ["KEEP DRY AND SHARE", "BEST AT BEDTIME", "ALWAYS SERVE WARM", "FOR COLD HANDS", "BEST AT BEDTIME"];
  for (let i = 0; i < 5; i++) {
    const cx = (i + 0.5) * PITCH;
    g.fillStyle = C.cream; g.textBaseline = "middle"; g.font = "400 33px 'Fell Double'"; spaced(g, top[i], cx, (T0 + T1) / 2 + 3, i % 2 ? 2.4 : 0.6);
    g.font = "400 28px 'Fell Double'"; spaced(g, bot[i], cx, (B0 + B1) / 2 + 2, i === 2 ? 0 : 1.4);
    g.fillStyle = C.goldLight; for (const y of [(T0 + T1) / 2, (B0 + B1) / 2]) { star(g, i * PITCH, y, 13); g.fill(); if (!i) { star(g, W, y, 13); g.fill(); } }
    // spandrels
    for (const s of [-1, 1]) { const x = cx + s * (PITCH / 2 - 1); g.fillStyle = C.gold; g.save(); g.beginPath(); g.rect(cx - (s < 0 ? PITCH / 2 : 0), T1 + 18, PITCH / 2, 200); g.clip(); sprig(g, x - s * 5, T1 + 58, s < 0 ? -0.42 : Math.PI + 0.42, s < 0 ? 1.05 : 1.05); sprig(g, x - s * 3, T1 + 66, s < 0 ? 0.62 : Math.PI - 0.62, 0.8); g.restore(); }
    g.fillStyle = C.goldLight; star(g, cx - PITCH / 2, T1 + 62, 15); g.fill(); if (!i) { star(g, W, T1 + 62, 15); g.fill(); }
    // column between two arches
    g.fillStyle = C.gold; for (let y = ATOP + AW + 14; y < ABOT + 4; y += 17) { for (const x of i ? [cx - PITCH / 2] : [0, W]) { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-3.2, -3.2, 6.4, 6.4); g.restore(); } }
    // frame and field
    for (const [gr, w, col] of [[13, 9, C.gold], [13, 2, C.goldLight], [4.5, 2.5, C.cream]]) { arch(g, cx, gr); g.lineWidth = w; g.strokeStyle = col; g.stroke(); }
    arch(e, cx, 13); e.lineWidth = 9; e.strokeStyle = "#fff"; e.stroke();
    arch(g, cx); g.fillStyle = C.cream; g.fill();
    g.save(); arch(g, cx, -1); g.clip();
    if (i >= 1 && i <= 3) {
      g.save(); arch(g, cx, -9); g.lineWidth = 2; g.strokeStyle = C.red; g.stroke(); g.restore();
      cup(g, cx, ATOP + 206, 0.97);
      // the title gets a clean ground
      g.save(); g.beginPath(); g.arc(cx, ATOP + AW, AW - 46, Math.PI * 1.06, -Math.PI * 0.06); g.arc(cx, ATOP + AW, AW - 11, -Math.PI * 0.06, Math.PI * 1.06, true); g.closePath(); g.fillStyle = C.cream; g.fill(); g.restore();
      g.fillStyle = C.ink; g.font = "400 37px 'Fell Double'"; arcText(g, "OLD MOTHER HUSH’S", cx, ATOP + AW, AW - 41, 0, 1.6);
      g.restore(); g.save();
      if (i === 2) { arch(g, cx, 9); g.clip(); }
      ribbon(g, cx, ABOT - 34, 356, 46, "DRINKING COCOA", 34);
    } else {
      g.save(); arch(g, cx, -9); g.lineWidth = 2; g.strokeStyle = C.red; g.stroke(); g.restore();
      g.textAlign = "center"; g.fillStyle = C.red; g.font = "400 44px 'Fell Double'"; g.fillText(i ? "Directions" : "Contents", cx, ATOP + 118);
      g.fillStyle = C.gold; star(g, cx, ATOP + 48, 24); g.fill(); star(g, cx - 42, ATOP + 66, 11); g.fill(); star(g, cx + 42, ATOP + 66, 11); g.fill();
      g.fillStyle = C.ink; g.font = "400 31px Fell"; const t = i ? ["One spoon for each cup,", "and one for the pot.", "Add hot milk, slowly.", "Stir twice.", "Say nothing."] : ["A quarter of a pound", "of peace and quiet.", "Will keep all winter,", "though it never has."];
      t.forEach((s, k) => g.fillText(s, cx, ATOP + 172 + k * 37)); g.fillStyle = C.red; g.fillRect(cx - 40, ATOP + 138, 80, 2);
      if (!i) { sprig(g, cx - 56, ATOP + 340, 0, 1); sprig(g, cx + 56, ATOP + 340, Math.PI, 1); }
    }
    g.restore();
  }
  // bottom of the body
  band(B1 + 9, BODY + 4, C.choc2);
  // lid skirt (rows 720..806) and dome (815..905, rim to middle)
  band(716, 910, C.choc); band(728, 798, C.choc); rule(724, 5); rule(796, 5);
  g.fillStyle = C.gold; for (let i = 0; i < 60; i++) { const x = (i + 0.5) * W / 60; if (i % 2) { star(g, x, 763, 12); g.fill(); } else sprig(g, x - 22, 765, 0, 0.8); }
  rule(836, 6); rule(848, 2.5);
  // inside of the tin (rows 912..1024): bare metal that has met a lot of candle smoke
  const gr = g.createLinearGradient(0, 912, 0, 1024); gr.addColorStop(0, "#0b0908"); gr.addColorStop(0.45, "#14100e"); gr.addColorStop(0.8, "#241c18"); gr.addColorStop(1, "#3a302a"); g.fillStyle = gr; g.fillRect(0, 912, W, 112);

  // scratches and chips
  const s = layer(W, H, "#000"), rnd = mul32(51);
  for (let i = 0; i < 230; i++) { const x = rnd() * W, y = rnd() * 906, a = (rnd() - 0.5) * 1.1 + (rnd() < 0.35 ? Math.PI / 2 : 0), l = 14 + Math.pow(rnd(), 3) * 170, k = (rnd() - 0.5) * 24; s.strokeStyle = `rgba(255,255,255,${0.25 + rnd() * 0.7})`; s.lineWidth = 0.6 + Math.pow(rnd(), 4) * 2.2; for (const o of [0, -W, W]) { s.beginPath(); s.moveTo(x + o, y); s.quadraticCurveTo(x + o + (Math.cos(a) * l) / 2 - Math.sin(a) * k, y + (Math.sin(a) * l) / 2 + Math.cos(a) * k, x + o + Math.cos(a) * l, y + Math.sin(a) * l); s.stroke(); } }
  const chip = (x, y, r) => { s.fillStyle = "#fff"; s.beginPath(); const n = 7; for (let i = 0; i < n; i++) { const a = (i / n) * 7 + rnd(), q = r * (0.5 + rnd() * 0.8); s.lineTo(x + Math.cos(a) * q * 1.4, y + Math.sin(a) * q); } s.closePath(); s.fill(); };
  for (let i = 0; i < 70; i++) chip(rnd() * W, 700 + rnd() * 14, 1.5 + rnd() * 5);
  for (let i = 0; i < 40; i++) chip(rnd() * W, rnd() < 0.5 ? 798 + rnd() * 8 : 722 + rnd() * 5, 1 + rnd() * 4);
  for (let i = 0; i < 46; i++) chip(rnd() * W, 30 + rnd() * 660, 1 + Math.pow(rnd(), 3) * 5);
  // chips along the cut edge of the opening
  for (let i = 0; i < 60; i++) { const a = Math.PI * (1 + rnd()); chip(W / 2 + Math.cos(a) * (AW + 2), ATOP + AW + Math.sin(a) * (AW + 2), 1 + rnd() * 4); if (i % 2) chip(W / 2 + (rnd() < 0.5 ? -1 : 1) * (AW + 2), lerp(ATOP + AW, ABOT, rnd()), 1 + rnd() * 4); }
  return { color: g, height: e, scratch: s.getImageData(0, 0, W, H).data };
}

const RUST = hex("#6f3416"), RUST2 = hex("#a55a26"), METAL = hex("#b3a996"), SOOT = hex("#0d0908");
function pixel(x, y, c, h, L, i) {
  const X = x / 64, Y = y / 64, inside = y > 911;
  if (inside) { const n = fbm(X * 1.5, Y * 11, 5, 4, 48), n2 = fbm(X * 8, Y * 30, 9, 3, 256), flake = smooth(n, 0.52, 0.66) * smooth(y, 975, 1020); return [mix3(c.map((v) => v * (0.78 + n * 0.30) * (0.9 + n2 * 0.2)), RUST, flake * 0.3), 0.58 + n * 0.25, n2 * 0.22]; }
  const low = fbm(X * 0.5, Y * 0.5, 1, 4, 16), fine = fbm(X * 9, Y * 9, 2, 3, 288), scr = L.scratch[i * 4] / 255;
  let rgb = c.map((v) => v * (0.80 + low * 0.34) * (0.95 + fine * 0.1)), ro = 0.40 - h * 0.1 + (low - 0.5) * 0.16 + (fine - 0.5) * 0.05, hh = h * 1.3 + fine * 0.10;
  // an old yellow varnish, darker towards the edges
  rgb = [rgb[0], rgb[1] * 0.975, rgb[2] * 0.93];
  // bare metal
  const m = scr * smooth(fine + low * 0.5, 0.42, 0.72); rgb = mix3(rgb, METAL.map((v) => v * (0.6 + fine * 0.5)), m); ro = lerp(ro, 0.42, m); hh -= scr * 0.9;
  // rust creeps in from the seams
  const edge = Math.max(smooth(y, 640, 712) * (y < 714 ? 1 : 0), smooth(-Math.min(x, W - x), -44, -2) * (y < 714 ? 0.85 : 0.3), y > 714 && y < 812 ? Math.max(smooth(y, 770, 806), smooth(-y, -740, -716)) * 0.8 : 0, y < 40 ? smooth(-y, -46, -18) * 0.75 : 0);
  const rn = fbm(X * 2.25, Y * 2.25, 21, 5, 72), rust = smooth(rn * 1.15 + edge * 0.5, 0.86, 1.06) * (edge > 0.02 ? 1 : 0), spots = smooth(fbm(X * 7, Y * 7, 33, 4, 224) + (low - 0.5) * 0.35, 0.80, 0.86) * 0.85;
  const r = Math.max(rust, spots); rgb = mix3(rgb, mix3(RUST, RUST2, fine), r * 0.92); ro = lerp(ro, 0.9, r); hh += r * (0.5 + fine * 1.4);
  // smoke above the fire opening
  const dx = (x - W / 2) / (AW * (1.06 - 0.22 * smooth(ATOP + 30 - y, 0, 170)) ), up = y < ATOP + AW ? 1 : 0, licks = fbm(X * 3.25, Y * 0.7, 41, 4, 104);
  let soot = 0;
  if (y < 714) { const top = ATOP + AW - Math.sqrt(Math.max(0, 1 - Math.min(1, dx * dx))) * AW; const d = (top - y) / 170; soot = up * smooth(1.12 - Math.abs(dx), 0, 0.55) * smooth(1.15 - d - licks * 0.75, 0, 0.62); const q = Math.hypot(x - W / 2, Math.min(0, y - ATOP - AW)) - AW; soot = q < -2 ? 0 : Math.max(soot, 0.7 * up * smooth(-q, -26, 4)); }
  else if (y < 812) soot = smooth(1 - Math.abs(x - W / 2) / 250, 0, 0.8) * smooth(y - 716, 0, 90) * (0.35 + licks * 0.7) * 0.85;
  soot = clamp(soot * 0.94); rgb = mix3(rgb, SOOT, soot); ro = lerp(ro, 0.93, soot); hh = lerp(hh, fine * 0.5, soot * 0.5);
  return [rgb, ro, hh];
}
produce(W, H, paint, pixel, 1.1);
