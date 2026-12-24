import * as THREE from "three";

/** Everything here is painted in code when the room loads. */

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finish(t: THREE.Texture, aniso = 8) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** R, G: soft tileable noise at two scales. B: fine grain. A: per-texel random. */
export function noiseTexture(size = 512) {
  const rnd = seeded(3);
  const out = new Uint8Array(size * size * 4);
  const layer = (cells: number, octaves: number) => {
    const sum = new Float32Array(size * size);
    let amp = 0.5;
    for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.55) {
      const g = Float32Array.from({ length: cells * cells }, rnd);
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * cells, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
        const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cells, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
          const a = x0 % cells, b = (x0 + 1) % cells;
          sum[y * size + x] += amp * ((g[r0 + a] * (1 - sx) + g[r0 + b] * sx) * (1 - sy) + (g[r1 + a] * (1 - sx) + g[r1 + b] * sx) * sy);
        }
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const v of sum) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return sum.map((v) => (v - lo) / (hi - lo));
  };
  const r = layer(4, 6), g = layer(16, 4), b = layer(128, 2);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = r[i] * 255; out[i * 4 + 1] = g[i] * 255; out[i * 4 + 2] = b[i] * 255; out[i * 4 + 3] = rnd() * 255;
  }
  return finish(new THREE.DataTexture(out, size, size, THREE.RGBAFormat));
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return [c, c.getContext("2d")!] as const;
}

/** Cast terrazzo: angular stone chips in warm cement, tileable. */
export function terrazzoTexture() {
  const S = 2048, rnd = seeded(41);
  const [c, g] = canvas(S, S);
  g.fillStyle = "#e9dccb"; g.fillRect(0, 0, S, S);
  const colors = ["#cf8a74", "#a65f57", "#dcb07a", "#7f9a9c", "#f7efe2", "#c6b8a4", "#a08672", "#e2b7a3", "#f7efe2", "#d3c4b0"];
  const chip = (r: number, col: string) => {
    const x = rnd() * S, y = rnd() * S, n = 5 + Math.floor(rnd() * 4), rot = rnd() * 7, sq = 0.55 + rnd() * 0.45;
    const pts = Array.from({ length: n }, (_, i) => {
      const a = rot + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.7, d = r * (0.65 + rnd() * 0.45);
      return [Math.cos(a) * d, Math.sin(a) * d * sq];
    });
    g.fillStyle = col;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (x + ox < -r * 2 || x + ox > S + r * 2 || y + oy < -r * 2 || y + oy > S + r * 2) continue;
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(x + ox + px, y + oy + py) : g.moveTo(x + ox + px, y + oy + py)));
      g.closePath(); g.fill();
    }
  };
  for (let i = 0; i < 5200; i++) chip(3 + rnd() * 5, colors[Math.floor(rnd() * colors.length)]);
  for (let i = 0; i < 1500; i++) chip(8 + rnd() * 11, colors[Math.floor(rnd() * colors.length)]);
  for (let i = 0; i < 70; i++) chip(22 + rnd() * 16, colors[Math.floor(rnd() * colors.length)]);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return finish(t, 16);
}

/** A tileable net of light, rendered once on the GPU. */
export function causticTexture(renderer: THREE.WebGLRenderer) {
  const rt = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false });
  const m = new THREE.ShaderMaterial({
    vertexShader: "varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: /* glsl */ `varying vec2 u;
      void main(){
        vec2 p = mod(u * 6.28318 * 2., 6.28318) - 250.; vec2 i = p; float c = 1.;
        for (int n = 0; n < 5; n++) {
          float t = 7.3 * (1. - 3.5 / float(n + 1));
          i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
          c += 1. / length(vec2(p.x / (sin(i.x + t) / .005), p.y / (cos(i.y + t) / .005)));
        }
        c = 1.17 - pow(c / 5., 1.4);
        gl_FragColor = vec4(vec3(min(pow(abs(c), 8.), 1.6)), 1.);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), scene = new THREE.Scene();
  quad.frustumCulled = false;
  scene.add(quad);
  renderer.setRenderTarget(rt);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(null);
  m.dispose(); quad.geometry.dispose();
  return rt.texture;
}

const SERIF = '"Goudy Bookletter 1911", Georgia, serif';

/** Engraved or painted lettering on a transparent ground. */
export function letteringTexture(lines: { text: string; size: number; gap?: number; spacing?: number }[], w: number, h: number, color: string) {
  const [c, g] = canvas(w, h);
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle";
  const total = lines.reduce((s, l) => s + l.size * 1.1 + (l.gap ?? 0), 0);
  let y = (h - total) / 2;
  for (const l of lines) {
    y += (l.gap ?? 0) + l.size * 0.55;
    g.font = `${l.size}px ${SERIF}`;
    (g as unknown as { letterSpacing: string }).letterSpacing = `${l.spacing ?? 0}px`;
    g.fillText(l.text, w / 2 + (l.spacing ?? 0) / 2, y);
    y += l.size * 0.55;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** A sea chart of the hotel's neighbourhood, for the wall. */
export function chartTexture() {
  const W = 1500, H = 1050, rnd = seeded(19);
  const [c, g] = canvas(W, H);
  g.fillStyle = "#efe2c8"; g.fillRect(0, 0, W, H);
  const bump = (x: number, y: number) =>
    Math.sin(x * 0.0061 + 1) * 0.6 + Math.cos(y * 0.0083 + x * 0.002) * 0.7 + Math.sin((x + y) * 0.0047) * 0.6 + Math.sin(x * 0.017 - y * 0.011) * 0.16;
  const S = 6;
  for (let y = 0; y < H; y += S) for (let x = 0; x < W; x += S) {
    const v = bump(x, y);
    g.fillStyle = v > 0.9 ? "#e3c795" : v > 0.45 ? "#dfe0cc" : v > -0.1 ? "#c5d6cf" : v > -0.7 ? "#a5c3c4" : "#84adb5";
    g.fillRect(x, y, S, S);
  }
  g.strokeStyle = "rgba(28,48,66,.55)"; g.lineWidth = 1.4;
  for (let k = -1.6; k < 1.8; k += 0.22) {
    g.beginPath();
    for (let y = 0; y < H; y += S) for (let x = 0; x < W; x += S) {
      const a = bump(x, y) - k, b = bump(x + S, y) - k, d = bump(x, y + S) - k;
      if (a * b < 0) { const t = a / (a - b); g.moveTo(x + t * S, y - S / 2); g.lineTo(x + t * S, y + S / 2); }
      if (a * d < 0) { const t = a / (a - d); g.moveTo(x - S / 2, y + t * S); g.lineTo(x + S / 2, y + t * S); }
    }
    g.stroke();
  }
  g.fillStyle = "rgba(28,36,51,.8)"; g.font = `19px ${SERIF}`; g.textAlign = "center";
  for (let i = 0; i < 90; i++) g.fillText(String(Math.floor(3000 + rnd() * 900)), 60 + rnd() * (W - 120), 60 + rnd() * (H - 120));
  g.strokeStyle = "#1c2433"; g.lineWidth = 3; g.strokeRect(26, 26, W - 52, H - 52); g.lineWidth = 1; g.strokeRect(36, 36, W - 72, H - 72);
  const cx = 1230, cy = 780;
  g.save(); g.translate(cx, cy);
  for (let i = 0; i < 16; i++) {
    g.rotate(Math.PI / 8);
    const L = i % 4 === 3 ? 130 : i % 2 ? 92 : 58;
    g.fillStyle = "#8c2f34"; g.beginPath(); g.moveTo(0, -L); g.lineTo(9, -14); g.lineTo(0, 0); g.fill();
    g.fillStyle = "#1c2433"; g.beginPath(); g.moveTo(0, -L); g.lineTo(-9, -14); g.lineTo(0, 0); g.fill();
  }
  g.restore();
  g.fillStyle = "#1c2433"; g.beginPath(); g.arc(640, 470, 10, 0, 7); g.fill();
  g.strokeStyle = "#8c2f34"; g.lineWidth = 3; g.setLineDash([12, 10]); g.beginPath(); g.moveTo(640, 470); g.quadraticCurveTo(840, 300, 1040, 330); g.stroke(); g.setLineDash([]);
  g.textAlign = "left"; g.font = `34px ${SERIF}`; g.fillText("you are here", 662, 484);
  g.font = `italic 28px ${SERIF}`; g.fillText("the moon, at low tide", 1010, 306);
  g.fillStyle = "#efe2c8"; g.fillRect(70, 70, 520, 170); g.strokeStyle = "#1c2433"; g.lineWidth = 2; g.strokeRect(70, 70, 520, 170);
  g.fillStyle = "#1c2433"; g.font = `58px ${SERIF}`; g.fillText("The Bottom", 96, 146); g.font = `27px ${SERIF}`; g.fillText("of the ocean and surrounding districts", 98, 200);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** The notice that every hotel room has to have. */
export function noticeTexture() {
  const W = 780, H = 1050;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#f3e9d6"; g.fillRect(0, 0, W, H);
  g.strokeStyle = "#8c2f34"; g.lineWidth = 6; g.strokeRect(34, 34, W - 68, H - 68);
  g.fillStyle = "#8c2f34"; g.textAlign = "center"; g.font = `76px ${SERIF}`; g.fillText("In Case of", W / 2, 150); g.fillText("Low Tide", W / 2, 232);
  g.fillStyle = "#1c2433"; g.font = `33px ${SERIF}`;
  ["Do not be alarmed.", "", "The sea has only stepped out.", "It has never once been late.", "", "Please do not go after it.", "", "The fish have been informed", "and prefer not to discuss it.", "", "Should the whale look in,", "a small wave is customary."].forEach((s, i) => g.fillText(s, W / 2, 330 + i * 48));
  g.fillStyle = "#8c2f34"; g.beginPath(); g.arc(W / 2, 960, 26, 0, 7); g.fill(); g.fillStyle = "#f3e9d6"; g.beginPath(); g.arc(W / 2 + 10, 954, 22, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
