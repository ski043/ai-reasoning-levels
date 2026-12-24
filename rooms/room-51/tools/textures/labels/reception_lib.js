// Shared by the reception labels: value noise, a wear overlay, and the layout of the print atlas (read by props/reception.py too).
window.ATLAS = {
  "size": [2048, 1024],
  "s0": [8, 8, 500, 130], "s1": [516, 8, 500, 130], "s2": [8, 146, 500, 130], "s3": [516, 146, 500, 130],
  "s4": [8, 284, 500, 130], "s5": [516, 284, 500, 130], "s6": [8, 422, 500, 130], "s7": [516, 422, 500, 130],
  "e0": [8, 562, 500, 12], "e1": [516, 562, 500, 12], "e2": [8, 580, 500, 12], "e3": [516, 580, 500, 12],
  "e4": [8, 598, 500, 12], "e5": [516, 598, 500, 12], "e6": [8, 616, 500, 12], "e7": [516, 616, 500, 12],
  "env": [1030, 8, 460, 307], "envback": [1500, 8, 460, 307],
  "tray": [1030, 324, 480, 222], "card": [1520, 324, 360, 240],
  "k0": [8, 640, 110, 150], "k1": [124, 640, 110, 150], "k2": [240, 640, 110, 150], "k3": [356, 640, 110, 150], "k4": [472, 640, 110, 150],
  "k5": [588, 640, 110, 150], "k6": [704, 640, 110, 150], "k7": [820, 640, 110, 150], "k8": [936, 640, 110, 150],
  "threadred": [1060, 580, 64, 256], "threadcream": [1132, 580, 64, 256], "threadgreen": [1204, 580, 64, 256],
  "doily": [8, 872, 512, 140],
  "glue": [1290, 700, 60, 60], "kraft": [1360, 700, 60, 60], "lining": [1430, 700, 120, 120], "inside": [1560, 700, 120, 120],
  "cotton": [530, 872, 300, 140], "creampaper": [1820, 700, 120, 120], "strike": [1290, 770, 60, 60], "ink": [1360, 770, 60, 60],
  "wool": [1820, 580, 120, 100],
  "paperedge": [8, 800, 512, 60], "twig": [530, 800, 256, 60], "rubber": [796, 800, 120, 60]
};
window.mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
window.vnoise = (() => {
  const r = mulberry(5), P = Array.from({ length: 4096 }, r), h = (x, y) => P[((x * 73) ^ (y * 179)) & 4095], s = (t) => t * t * (3 - 2 * t);
  return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = s(x - i), v = s(y - j); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; };
})();
window.fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1 + 9, y * 2.1) * 0.28 + vnoise(x * 4.3, y * 4.3 + 5) * 0.15 + vnoise(x * 9, y * 9) * 0.07;
/** Rubs the edges of a printed rectangle down to the card. amount ~ how far in, in pixels. */
window.wear = (ctx, [x, y, w, h], { rgb = [214, 192, 154], amount = 7, corners = 1, spots = 0.0, seed = 0, alpha = 0.85 } = {}) => {
  const img = ctx.getImageData(x, y, w, h), d = img.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const ex = Math.min(i, w - 1 - i), ey = Math.min(j, h - 1 - j), c = Math.hypot(Math.max(0, 14 - ex), Math.max(0, 14 - ey)) * corners;
    const e = Math.min(ex, ey), n = fbm((i + seed * 91) / 13, (j + seed * 37) / 13), m = fbm((i + seed * 17) / 3.1, (j + seed * 5) / 3.1);
    let k = (n - 0.30) * amount * 2.2 - e + c * 0.32 - 2 + (m - 0.5) * 5;
    if (spots) k = Math.max(k, (fbm((i + seed * 3) / 22, (j + seed) / 9) - (0.78 - spots)) * 60 * (m + 0.2));
    const a = Math.max(0, Math.min(1, k * 0.6)) * alpha;
    if (a <= 0) continue;
    const o = (j * w + i) * 4, g = (m - 0.5) * 26, A = d[o + 3] / 255;
    for (let c2 = 0; c2 < 3; c2++) d[o + c2] = (d[o + c2] * A * (1 - a) + (rgb[c2] + g) * a) / Math.max(1e-3, A * (1 - a) + a);
    d[o + 3] = Math.max(d[o + 3], a * 255);
  }
  ctx.putImageData(img, x, y);
};
/** Paints mottled, slightly grainy colour. */
window.paint = (ctx, [x, y, w, h], hex, { mottle = 0.10, fine = 0.04, size = 60, seed = 0, warm = 1, streak = 1 } = {}) => {
  const c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)), img = ctx.createImageData(w, h), d = img.data, r = mulberry(seed + 11);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = (j * w + i) * 4, m = (fbm((i + seed * 71) / size / streak, (j + seed * 13) / size) - 0.5) * 2 * mottle, f = (r() - 0.5) * 2 * fine;
    for (let k = 0; k < 3; k++) d[o + k] = Math.max(0, Math.min(255, c[k] * (1 + f + m * (m < 0 ? [0.8, 1, 1.35][k] * warm + 1 - warm : 1))));
    d[o + 3] = 255;
  }
  ctx.putImageData(img, x, y);
};
/** Grime for a layer with mix-blend-mode: multiply: darker towards the edges of the rectangle. */
window.grime = (ctx, [x, y, w, h], { edge = 0.25, reach = 24, mottle = 0.10, size = 50, seed = 0 } = {}) => {
  const img = ctx.createImageData(w, h), d = img.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const e = Math.min(i, w - 1 - i, j, h - 1 - j), n = fbm((i + seed * 71) / size, (j + seed * 13) / size), o = (j * w + i) * 4;
    const k = Math.exp(-e / reach) * edge * (0.4 + n * 1.2) + Math.max(0, n - 0.45) * mottle * 2;
    d[o] = 255 * (1 - k * 0.75); d[o + 1] = 255 * (1 - k * 0.95); d[o + 2] = 255 * (1 - k * 1.2); d[o + 3] = 255;
  }
  ctx.putImageData(img, x, y);
};
/** Three stacked layers: base canvas, svg, multiply canvas and top canvas. */
window.layers = (W, H, svg, defs = "") => {
  document.body.innerHTML = `<style>.L{position:absolute;left:0;top:0;width:${W}px;height:${H}px}</style><canvas class="L" id="base" width="${W}" height="${H}"></canvas>` +
    `<svg class="L" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><defs>${defs}<filter id="ink" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="4" result="t"/><feColorMatrix in="t" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.2 2.75" result="m"/><feDisplacementMap in="SourceGraphic" in2="t" scale="1.6" result="d"/><feComposite in="d" in2="m" operator="in"/></filter></defs>${svg}</svg>` +
    `<canvas class="L" id="mul" width="${W}" height="${H}" style="mix-blend-mode:multiply"></canvas><canvas class="L" id="top" width="${W}" height="${H}"></canvas>`;
  return ["base", "mul", "top"].map((k) => document.getElementById(k).getContext("2d", { willReadFrequently: true }));
};
/** Little emblems, all drawn here. Each fits a box from -10 to 10. */
window.EMBLEM = {
  bell: '<path d="M0-9.4a1.6 1.6 0 0 1 1.5 2.1C5-6.3 6.3-3.200 6.300 0c0 3.200.9 4.700 2.500 6H-8.800c1.600-1.300 2.500-2.800 2.500-6 0-3.200 1.300-6.300 4.800-7.300A1.600 1.600 0 0 1 0-9.400zM-2.300 7h4.600a2.300 2.300 0 0 1-4.600 0z"/>',
  fir: '<path d="M0-10 3.600-4.600H2L5.800.6H3.700L8 6.400H1.200V10h-2.400V6.400H-8L-3.700.6H-5.800L-2-4.600H-3.600z"/>',
  star: '<path d="M0-10 2.350-3.240 9.510-3.090 3.800 1.240 5.880 8.090 0 4 -5.880 8.090-3.800 1.240-9.510-3.090-2.350-3.240z"/>',
  moon: '<path d="M3.500-9.300A9.600 9.600 0 1 0 8.900 4.600 8.200 8.200 0 0 1 3.500-9.300z"/><path d="M6.300-5.800l.8 1.700 1.900.2-1.400 1.300.4 1.900-1.700-1-1.700 1 .4-1.900-1.400-1.300 1.900-.2z"/>',
  mouse: '<path d="M-9.500 4.500c.3-4.200 3.500-7.300 8-7.300 1.300 0 2.500.2 3.500.6A3 3 0 1 1 6.200-.300C8 .8 9.300 2.300 9.900 3.900c-.9 1-2.700 1.500-4.500 1.600H-7c-1.500 0-2.500-.3-2.500-1z"/><path d="M-9 4.700c-1.500 1.700-.4 3.400 1.800 3.200 2.700-.2 4.700-1.400 8-.8" fill="none" stroke="currentColor" stroke-width="1"/>',
  key: '<path fill-rule="evenodd" d="M-5.500-4.300a4.300 4.300 0 0 1 4.200 3.300H9.700v5.300H7.400V1.800H5.700v2H3.500V1.200h-4.800A4.300 4.300 0 1 1-5.500-4.300zm0 2.500a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600z"/>',
  flame: '<path d="M.8-10C1.500-6 6.300-3.500 6.300 2.300 6.300 6.700 3.400 9.500 0 9.500S-6.300 6.700-6.300 2.900C-6.300-.4-4.300-2-3.700-4.600-2.200-3.800-1.500-2.500-1.400-1.200.6-3.400 1.300-6.800.8-10z"/>',
  teapot: '<path d="M-1-7.500a1.400 1.400 0 0 1 2.800 0l1.200 1.300c2 .6 3.200 2 3.600 3.900 1.700-.9 3.600.1 3.400 2.300C9.800 2.800 8 5 5 5.600 4 7 2.800 7.500 1.200 7.500h-3.400c-2.400 0-4-1.300-5-3.700L-10-1.200l-.4-1.600h2.200L-6.200.2c.2-3.400 1.400-5.500 4.200-6.400zM6.700-.6C6.700 1.200 6.300 2.700 5.900 3.800 7.300 3.200 8.200 1.600 8.200.2 8.200-.8 7.400-1.200 6.700-.6z"/>'
};
window.emblem = (k, x, y, size, fill, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${size / 20})" fill="${fill}" color="${fill}">${EMBLEM[k]}</g>`;
