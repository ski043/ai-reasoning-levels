// All textures are generated here: noise, the moon (baked once on the GPU) and
// the dial of the clock tower.
import * as THREE from 'three';
import { HASH } from './glsl';
import { canvas2d, mulberry32 } from './util';

/** Tileable noise. R and G: soft fbm, B: fine grain, A: white noise. */
export function makeNoiseTexture(size = 256): THREE.DataTexture {
  const rnd = mulberry32(365);
  const data = new Uint8Array(size * size * 4);
  const channel = (base: number, octaves: number, gain: number) => {
    const out = new Float32Array(size * size);
    let amp = 1;
    for (let o = 0; o < octaves; o++) {
      const cells = base << o;
      const lat = new Float32Array(cells * cells);
      for (let i = 0; i < lat.length; i++) lat[i] = rnd();
      const step = cells / size;
      for (let y = 0; y < size; y++) {
        const fy = y * step;
        const y0 = Math.floor(fy);
        const y1 = (y0 + 1) % cells;
        let ty = fy - y0;
        ty = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < size; x++) {
          const fx = x * step;
          const x0 = Math.floor(fx);
          const x1 = (x0 + 1) % cells;
          let tx = fx - x0;
          tx = tx * tx * (3 - 2 * tx);
          const a = lat[y0 * cells + x0] + (lat[y0 * cells + x1] - lat[y0 * cells + x0]) * tx;
          const b = lat[y1 * cells + x0] + (lat[y1 * cells + x1] - lat[y1 * cells + x0]) * tx;
          out[y * size + x] += (a + (b - a) * ty) * amp;
        }
      }
      amp *= gain;
    }
    let min = Infinity, max = -Infinity;
    for (const v of out) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - min) / (max - min);
    return out;
  };
  const r = channel(4, 5, 0.55);
  const g = channel(5, 5, 0.55);
  const b = channel(32, 2, 0.6);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = r[i] * 255;
    data[i * 4 + 1] = g[i] * 255;
    data[i * 4 + 2] = b[i] * 255;
    data[i * 4 + 3] = rnd() * 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const MOON_FRAG = /* glsl */ `
varying vec2 vUv;
${HASH}
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.53; } return s; }

// returns x: height, y: albedo offset
vec2 craters(vec3 n, float scale, float density) {
  vec3 p = n * scale;
  vec3 i = floor(p);
  vec2 res = vec2(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = i + vec3(x, y, z);
    if (h13(c + 5.5) > density) continue;
    vec3 o = c + h33(c);
    float r = 0.18 + 0.30 * pow(h13(c + 9.1), 2.0);
    float d = length(p - o) / r;
    if (d > 2.2) continue;
    float bowl = -smoothstep(1.0, 0.25, d) * 0.6;
    float rim = exp(-pow(abs((d - 1.0) / 0.17), 2.0)) * 0.55;
    res.x += (bowl + rim) * r / scale;
    float fresh = step(0.72, h13(c + 2.7));
    res.y += rim * (0.10 + fresh * 0.22) - smoothstep(0.9, 0.3, d) * 0.04 + fresh * exp(-d * 1.6) * 0.12;
  }
  return res;
}

float rays(vec3 n, vec3 c, float len, float seed) {
  vec3 t = normalize(cross(c, vec3(0.3, 1.0, 0.2)));
  vec3 b = cross(c, t);
  float ang = atan(dot(n, b), dot(n, t));
  float dist = acos(clamp(dot(n, c), -1.0, 1.0));
  float streak = vn(vec3(cos(ang) * 14.0, sin(ang) * 14.0, seed)) * vn(vec3(cos(ang) * 31.0, sin(ang) * 31.0, seed + 3.0));
  return smoothstep(0.22, 0.55, streak) * exp(-dist / len) * smoothstep(0.03, 0.09, dist) + exp(-dist * dist / 0.0016) * 1.2;
}

float maria(vec3 n) {
  vec3 w = n + (vec3(fbm(n * 2.3), fbm(n * 2.3 + 11.0), fbm(n * 2.3 + 23.0)) - 0.5) * 0.55;
  float m = 0.0;
  m = max(m, smoothstep(0.36, 0.22, distance(w, normalize(vec3(-0.34, 0.45, 0.82)))));
  m = max(m, smoothstep(0.30, 0.17, distance(w, normalize(vec3(0.18, 0.38, 0.90)))));
  m = max(m, smoothstep(0.34, 0.20, distance(w, normalize(vec3(0.40, 0.12, 0.90)))));
  m = max(m, smoothstep(0.24, 0.12, distance(w, normalize(vec3(0.72, 0.30, 0.62)))));
  m = max(m, smoothstep(0.50, 0.25, distance(w, normalize(vec3(-0.70, 0.05, 0.70)))));
  m = max(m, smoothstep(0.28, 0.14, distance(w, normalize(vec3(-0.22, -0.34, 0.90)))));
  m = max(m, smoothstep(0.22, 0.10, distance(w, normalize(vec3(0.55, -0.20, 0.80)))));
  return clamp(m, 0.0, 1.0);
}

float heightAt(vec3 n) {
  return craters(n, 4.0, 0.35).x + craters(n, 9.0, 0.55).x + craters(n, 21.0, 0.7).x + craters(n, 47.0, 0.7).x * 0.8;
}

void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float r2 = dot(q, q);
  float rr = min(r2, 0.9995);
  vec2 qc = r2 > 0.9995 ? q * sqrt(rr / r2) : q;
  vec3 n = vec3(qc, sqrt(max(0.0, 1.0 - dot(qc, qc))));
  vec2 c1 = craters(n, 4.0, 0.35), c2 = craters(n, 9.0, 0.55), c3 = craters(n, 21.0, 0.7), c4 = craters(n, 47.0, 0.7);
  float m = maria(n);
  float alb = 0.66 + (fbm(n * 5.0) - 0.5) * 0.34 + (fbm(n * 19.0) - 0.5) * 0.16;
  alb = mix(alb, 0.30 + (fbm(n * 9.0) - 0.5) * 0.16, m * 0.92);
  alb += (c1.y + c2.y * 0.9 + c3.y * 0.7 + c4.y * 0.5) * (1.0 - 0.55 * m);
  alb += rays(n, normalize(vec3(-0.10, -0.68, 0.73)), 0.55, 1.0) * 0.20;
  alb += rays(n, normalize(vec3(-0.45, 0.14, 0.88)), 0.20, 7.0) * 0.16;
  alb += rays(n, normalize(vec3(0.62, -0.05, 0.60)), 0.16, 13.0) * 0.10;
  alb = clamp(alb, 0.12, 1.1);

  // relief from the crater height field
  vec3 t = normalize(cross(vec3(0.0, 1.0, 0.0), n));
  vec3 b = cross(n, t);
  float e = 0.0035;
  float h0 = c1.x + c2.x + c3.x + c4.x * 0.8;
  float hx = heightAt(normalize(n + t * e));
  float hy = heightAt(normalize(n + b * e));
  vec3 bn = normalize(n - (t * (hx - h0) + b * (hy - h0)) / e * 0.85);
  vec3 sun = normalize(vec3(-0.52, 0.22, 0.80));
  float mu0 = max(dot(bn, sun), 0.0);
  float mu = max(n.z, 0.05);
  float lit = 2.0 * mu0 / (mu0 + mu + 0.001);
  lit *= smoothstep(-0.02, 0.22, dot(n, sun));
  vec3 col = alb * lit * vec3(1.0, 0.955, 0.87) + vec3(0.010, 0.016, 0.034) * (0.4 + alb);
  col = mix(col, col * vec3(0.86, 0.90, 1.0), m * 0.5);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function bakeMoon(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(768, 768, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    depthBuffer: false,
  });
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: MOON_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  scene.add(quad);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  quad.geometry.dispose();
  mat.dispose();
  return rt;
}

/** Ivory glass dial with Roman numerals and a gilded sunburst. */
export function makeClockDial(): THREE.CanvasTexture {
  const S = 1024;
  const { c, g } = canvas2d(S, S);
  const C = S / 2;
  const R = S / 2;
  const bg = g.createRadialGradient(C, C * 0.92, 20, C, C, R);
  bg.addColorStop(0, '#fff7df');
  bg.addColorStop(0.55, '#fbe9bd');
  bg.addColorStop(0.9, '#eccb86');
  bg.addColorStop(1, '#c99a52');
  g.fillStyle = bg;
  g.beginPath();
  g.arc(C, C, R, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.translate(C, C);
  // sunburst
  for (let i = 0; i < 48; i++) {
    g.rotate((Math.PI * 2) / 48);
    g.fillStyle = i % 2 ? 'rgba(176,128,48,0.16)' : 'rgba(176,128,48,0.07)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-9, -R * 0.52);
    g.lineTo(0, -R * (i % 4 === 0 ? 0.60 : 0.55));
    g.lineTo(9, -R * 0.52);
    g.fill();
  }
  const ring = (r: number, w: number, col: string) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  };
  const ink = '#161226';
  ring(R - 10, 20, '#7a5520');
  ring(R - 34, 5, ink);
  ring(R * 0.845, 4, ink);
  ring(R * 0.60, 7, ink);
  ring(R * 0.575, 2, ink);
  ring(R * 0.16, 4, '#8a6428');
  // minute track
  for (let i = 0; i < 60; i++) {
    g.save();
    g.rotate((i / 60) * Math.PI * 2);
    g.fillStyle = ink;
    if (i % 5 === 0) {
      g.beginPath();
      g.moveTo(0, -R * 0.93);
      g.lineTo(9, -R * 0.89);
      g.lineTo(0, -R * 0.85);
      g.lineTo(-9, -R * 0.89);
      g.fill();
    } else g.fillRect(-3, -R * 0.915, 6, R * 0.055);
    g.restore();
  }
  const numerals = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.lineWidth = 3.5;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${S * 0.108}px "Didot", "Bodoni 72", "Playfair Display", Georgia, serif`;
  for (let i = 0; i < 12; i++) {
    g.save();
    g.rotate((i / 12) * Math.PI * 2);
    g.translate(0, -R * 0.722);
    const wide = g.measureText(numerals[i]).width;
    g.scale(Math.min(1, (R * 0.29) / wide), 1.12);
    g.fillText(numerals[i], 0, 4);
    g.strokeText(numerals[i], 0, 4);
    g.restore();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
