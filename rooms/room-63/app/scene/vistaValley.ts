import * as THREE from "three";

type Vec = [number, number, number];
type Rand = () => number;
const { sin, cos, min, max, hypot, PI } = Math;

function height(x: number, z: number) {
  const d = hypot(x, z);
  return (
    -11.7 -
    0.017 * d +
    9.7 * Math.exp(-((d - 6) ** 2) / 146) +
    11.4 * THREE.MathUtils.smoothstep(d, 44, 143) +
    1.2 * sin(z * 0.128 + x * 0.058) +
    0.56 * sin(x * 0.21 - z * 0.048) +
    0.21 * sin(z * 0.35 + x * 0.18) +
    min(Math.abs(x) * 0.052, 5.5)
  );
}

const hazeColor = new THREE.Color(0x405a8d);
const haze = (d: number) => THREE.MathUtils.smoothstep(d, 30, 210) * 0.83;

// A small light map keeps all ground shadows, lamp pools and the sleigh track
// in one draw. Red stores occlusion, green stores warm light on the snow.
function groundLight() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1536;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 1536, 1536);
  ctx.translate(768, 768);
  ctx.scale(1536 / 352, 1536 / 352);
  const stamp = (x: number, z: number, w: number, h: number, lit: boolean, amount: number, angle = 0) => {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(angle);
    ctx.scale(w, h);
    const fade = ctx.createRadialGradient(0, 0, 0.03, 0, 0, 1);
    const rgb = lit ? "0,255,0" : "255,0,0";
    fade.addColorStop(0, "rgba(" + rgb + "," + amount + ")");
    fade.addColorStop(1, "rgba(" + rgb + ",0)");
    ctx.fillStyle = fade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  ctx.strokeStyle = "rgba(255,0,0,.22)";
  ctx.lineWidth = 2.7;
  ctx.beginPath();
  for (let z = -10; z > -84; z -= 0.3) ctx.lineTo(6 * sin(z * 0.15), z);
  ctx.stroke();
  const map = new THREE.CanvasTexture(canvas);
  return { stamp, map };
}
type GroundStamp = ReturnType<typeof groundLight>["stamp"];

function snowyHills(scene: THREE.Scene, map: THREE.Texture) {
  const pos: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const N = 156,
    M = 79;
  const c = new THREE.Color(),
    icy = new THREE.Color(0x7196cc);
  for (let i = 0; i <= M; ++i) {
    const r = 4 + i * (0.62 + 0.028 * i);
    for (let j = 0; j <= N; ++j) {
      const a = (2 * PI * j) / N,
        x = sin(a) * r,
        z = cos(a) * r;
      const y = height(x, z);
      pos.push(x, y, z);
      const slope = y - height(x + 1, z - 0.4);
      const light = min(0.95, max(0, 0.48 + slope * 1.1 + 0.1 * sin(x * 0.84 + z * 0.43)));
      c.setHex(0x21375e).lerp(icy, light).lerp(hazeColor, haze(r));
      colors.push(c.r, c.g, c.b);
      const k = i * (N + 1) + j;
      if (i < M && j < N) indices.push(k, k + 1, k + N + 1, k + 1, k + N + 2, k + N + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  scene.add(
    new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        uniforms: { lightMap: { value: map } },
        vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 snow;
      void main(){
        vUv=.5+vec2(position.x,-position.z)/352.;
        snow=color; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
        fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 snow;
      uniform sampler2D lightMap;
      void main(){
        vec2 s=texture2D(lightMap,vUv).rg;
        vec3 col=snow*(1.-s.x*.88) + vec3(.52,.217,.048)*s.y;
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
      }),
    ),
  );
}

function spruceAtlas(random: Rand) {
  const canvas = document.createElement("canvas");
  canvas.width = 1536;
  canvas.height = 768;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.lineCap = "round";
  const stroke = (x: number, y: number, x2: number, y2: number, width: number, color: string) => {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x2, y2);
    c.stroke();
  };
  for (let i = 0; i < 4; ++i) {
    const center = 192 + 384 * i;
    stroke(center, 16, center, 758, 9, "#101d36");
    for (let t = 1; t > 0.002; t -= 0.012 + random() * 0.019) {
      const y = 12 + t * 633;
      const span = (16 + 155 * t ** 0.66) * (0.59 + 0.41 * random());
      const lift = 1 + 33 * t + random() * 32;
      const depth = random();
      for (const sign of [-1, 1]) {
        const width = span * (0.61 + 0.39 * random());
        const tip = center + sign * width;
        const dark = depth > 0.48 ? "#0c1c36" : "#192c4a";
        stroke(center, y, tip, y + lift, 6 + 10 * t, dark);
        const twigs = 13 + Math.round(t * 24);
        for (let j = 0; j < twigs; ++j) {
          const u = j / twigs,
            x = center + sign * u * width;
          const b = y + u * lift,
            end = x + sign * (2 + random() * 15) * (0.2 + t);
          const len = (14 + random() * 34) * (1 - u * 0.53) * (0.52 + t * 0.69);
          stroke(x, b, end, b + len, 4 + 7 * random(), dark);
          stroke(x, b + 6, end + sign * 6, b + len * 0.78, 2, "#0f1f35");
          if (random() > 0.09) {
            const v = sign > 0 ? 1 : -0.08;
            const hue = depth * 0.58 + random() * 0.53 + v * 0.08;
            const snow = hue > 0.98 ? "#a4bfdd" : hue > 0.77 ? "#6b8eb9" : hue > 0.52 ? "#486d99" : "#2c4b72";
            stroke(x, b - 3, end, b + len * 0.57 - 2, 3 + random() * 7, snow);
            stroke(x, b - 6, end + sign * 4, b + len * 0.37 - 8, 1 + random() * 4, snow);
          }
        }
      }
    }
    stroke(center, 5, center, 21, 3, "#7495b5");
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function pines(scene: THREE.Scene, random: Rand, houses: Vec[], stamp: GroundStamp) {
  const map = spruceAtlas(random);
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    fog: number[] = [],
    stems: number[] = [];
  const tree = (x: number, z: number, h: number) => {
    const y = height(x, z) - 0.24;
    const dist = hypot(x, z);
    const u = Math.floor(random() * 4) / 4;
    const a = Math.atan2(x, -z) + (random() - 0.5) * 0.72;
    const extent = h * (random() * 0.065 + 0.185);
    const tint = 0.78 + 0.48 * random();
    if (dist < 128) {
      stamp(x, z, extent * 1.15, extent * 1.15, false, 0.95);
      stamp(x - 0.29 * h, z + 0.48 * h, extent, 1.01 * h, false, 0.72, 0.52);
    }
    // Close spruces have curved, tapering canopies. The far forest uses a
    // single panel per tree, oriented toward the center of the valley.
    const n = dist < 24 ? (h > 7 ? 8 : 4) : 1;
    const k = pos.length / 3;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const dx = extent * ((i * 2) / n - 1);
        const v = j / n;
        pos.push(x + dx * cos(a), y + v * h, z + dx * sin(a));
        uv.push(u + (0.25 * i) / n, v);
        fog.push(haze(dist), tint * (0.61 + 0.39 * v));
        if (n > 1) stems.push(x, z, dx, extent);
        else stems.push(0, 0, 0, 0);
        if (i < n && j < n) {
          const q = k + j * (n + 1) + i;
          indices.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1);
        }
      }
  };
  // Frame the view from the suite with a few tall snow-laden firs.
  tree(-8.45, -11.2, 11.8);
  tree(9.1, -12.6, 12.8);
  tree(6.8, -10.6, 7.35);
  tree(-10.8, -13.3, 12.7);
  for (let i = 0; i < 5200; ++i) {
    const a = (random() - 0.5) * 4.17,
      d = 12 + 183 * random() ** 0.89;
    const x = sin(a) * d,
      z = -cos(a) * d;
    if ((d < 23 && Math.abs(x) < 7.9) || (d < 53 && Math.abs(x - 6 * sin(z * 0.15)) < 2.2)) continue;
    if (sin(x * 0.17 + z * 0.055) + 0.85 * sin(z * 0.25 - x * 0.091) > 0.45 + random() && d > 24) continue;
    if (houses.some(([hx, hz, r]) => (hx - x) ** 2 + (hz - z) ** 2 < r * r)) continue;
    const h = d < 24 ? 3.2 + random() * 4.7 : d < 85 ? 1.7 + 5.7 * random() : 1.5 + 3.6 * random();
    tree(x, z, h);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("mist", new THREE.Float32BufferAttribute(fog, 2));
  g.setAttribute("stem", new THREE.Float32BufferAttribute(stems, 4));
  g.setIndex(indices);
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { forest: { value: map }, horizon: { value: hazeColor } },
    vertexShader: /* glsl */ `
      attribute vec2 mist;
      attribute vec4 stem;
      varying vec2 vUv, tint;
      void main(){
        vUv=uv; tint=mist;
        vec3 p=position;
        if(stem.w>0.) {
          vec2 dir=normalize(cameraPosition.xz-stem.xy);
          vec2 ortho=vec2(dir.y,-dir.x);
          float radius=stem.w*(.93-.87*uv.y);
          float depth=sqrt(max(0.,radius*radius-stem.z*stem.z));
          p.xz=stem.xy+stem.z*ortho+depth*dir;
          tint.y*=.82+stem.z*.24/stem.w+.17*depth/stem.w;
        }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv, tint;
      uniform sampler2D forest;
      uniform vec3 horizon;
      void main(){
        vec4 c=texture2D(forest,vUv);
        if(c.a<.38) discard;
        gl_FragColor=vec4(mix(c.rgb*tint.y,horizon,tint.x),1.);
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Mesh(g, m));
}

function village(scene: THREE.Scene, random: Rand, stamp: GroundStamp) {
  const occupied: Vec[] = [];
  const pos: number[] = [],
    colors: number[] = [],
    lamps: number[] = [],
    attrs: number[] = [];
  const color = new THREE.Color();
  function triangle(a: Vec, b: Vec, c: Vec, hex: number) {
    pos.push(...a, ...b, ...c);
    color.setHex(hex).lerp(hazeColor, haze(hypot(a[0], a[2])) * (hex > 0xb00000 ? 0.35 : 1));
    for (let i = 0; i < 3; ++i) colors.push(color.r, color.g, color.b);
  }
  function quad(a: Vec, b: Vec, c: Vec, d: Vec, hex: number) {
    triangle(a, b, c, hex);
    triangle(a, c, d, hex);
  }
  function glow(p: Vec, size: number, opacity: number) {
    lamps.push(...p);
    attrs.push(size, opacity);
  }
  function chalet(x: number, z: number, w: number, tower = false) {
    const a = -Math.atan2(x, -z) + (random() - 0.5) * 1.66;
    const y = height(x, z) - 0.25;
    const lot = w * 1.72;
    if (!tower) w *= 0.85;
    const eave = tower ? 7.7 : w * (1.1 + random() * 0.71);
    const roof = eave + w * 0.83,
      depth = w * 1.11;
    const p = (u: number, v: number, q: number): Vec => [
      x + u * cos(a) + q * sin(a),
      y + v,
      z + q * cos(a) - u * sin(a),
    ];
    const timber = [0x42333c, 0x2a2734, 0x443641, 0x352b38, 0x65657a];
    const facade = tower ? 0xaaa2a3 : timber[Math.floor(random() * timber.length)];
    const line = (lo: number, hi: number, z: number, h: number, hex: number) => {
      quad(p(lo, h, z), p(hi, h, z), p(hi, h + 0.095, z), p(lo, h + 0.095, z), hex);
    };
    const window = (u: number, v: number, q: number, width: number, h: number, side = false) => {
      const point = (x: number, y: number, o: number) => (side ? p(u + o, y, q + x) : p(u + x, y, q + o));
      const lit = random() > 0.18 || tower;
      const ink = lit ? (random() < 0.52 ? 0xffdf83 : 0xffae45) : 0x101e39;
      const sign = side ? Math.sign(u) : 1;
      quad(
        point(-width / 2, v, 0.035 * sign),
        point(width / 2, v, 0.035 * sign),
        point(width / 2, v + h, 0.035 * sign),
        point(-width / 2, v + h, 0.035 * sign),
        ink,
      );
      if (lit) {
        glow(point(0, v + h * 0.45, 0.12 * sign), width * 5.6, 0.59);
        if (hypot(x, z) < 70) {
          quad(
            point(-0.027, v, 0.06 * sign),
            point(0.027, v, 0.06 * sign),
            point(0.027, v + h, 0.06 * sign),
            point(-0.027, v + h, 0.06 * sign),
            0x50322c,
          );
          quad(
            point(-width / 2, v + 0.44, 0.06 * sign),
            point(width / 2, v + 0.44, 0.06 * sign),
            point(width / 2, v + 0.5, 0.06 * sign),
            point(-width / 2, v + 0.5, 0.06 * sign),
            0x50322c,
          );
        }
      }
    };

    for (const side of [-1, 1]) {
      quad(
        p(-w, -1, side * depth),
        p(w, -1, side * depth),
        p(w, eave, side * depth),
        p(-w, eave, side * depth),
        facade,
      );
      quad(
        p(side * w, -1, -depth),
        p(side * w, -1, depth),
        p(side * w, eave, depth),
        p(side * w, eave, -depth),
        side > 0 ? 0x494052 : 0x211f35,
      );
      if (!tower) {
        triangle(p(-w, eave, side * depth), p(w, eave, side * depth), p(0, roof, side * depth), facade);
        const lip = w * 1.17,
          edge = depth + 0.36,
          top = roof + 0.18;
        quad(
          p(side * lip, eave, -edge),
          p(side * lip, eave, edge),
          p(0, top, edge),
          p(0, top, -edge),
          side > 0 ? 0x92afd0 : 0x5875a3,
        );
        quad(
          p(side * lip, eave - 0.15, edge),
          p(side * lip, eave, edge),
          p(0, top, edge),
          p(0, top - 0.15, edge),
          0xbfd5f0,
        );
      } else {
        const spire = 12.5;
        triangle(p(-w, eave, side * depth), p(w, eave, side * depth), p(0, spire, 0), 0x314163);
        triangle(
          p(side * w, eave, -depth),
          p(side * w, eave, depth),
          p(0, spire, 0),
          side > 0 ? 0x7296bc : 0x172444,
        );
        line(-w - 0.12, w + 0.12, depth + 0.08, eave - 0.16, 0x9cabb7);
      }
      for (let k = 0.82; k < eave - 0.73; k += 1.73) {
        window(side * w * 0.57, k, depth, w * 0.29, 0.78);
        for (let j = -1; j <= 1; j++) window(side * w, k, j * w * 0.6, w * 0.25, 0.71, true);
      }
    }
    if (tower) {
      window(0, 5.46, depth, 0.54, 1.48);
      window(0, 0.3, depth, 0.83, 2.05);
      glow(p(0, 12.56, 0), 2.5, 1);
    } else {
      window(0, eave + 0.02, depth, 0.63, 0.73);
      quad(
        p(-0.39, 0.05, depth + 0.04),
        p(0.39, 0.05, depth + 0.04),
        p(0.39, 1.84, depth + 0.04),
        p(-0.39, 1.84, depth + 0.04),
        0x261e2a,
      );
      const chimney = (sin(x + z) > 0 ? 1 : -1) * w * 0.5;
      const base = roof - 0.52 * w,
        tip = roof + 0.61;
      const stack = (a: number, h: number, b: number): Vec => p(chimney + a, h, b - depth * 0.43);
      for (const s of [-1, 1]) {
        quad(
          stack(-0.24, base, s * 0.21),
          stack(0.24, base, s * 0.21),
          stack(0.24, tip, s * 0.21),
          stack(-0.24, tip, s * 0.21),
          0x46323c,
        );
        quad(
          stack(s * 0.24, base, -0.21),
          stack(s * 0.24, base, 0.21),
          stack(s * 0.24, tip, 0.21),
          stack(s * 0.24, tip, -0.21),
          0x2b2433,
        );
      }
      quad(
        stack(-0.31, tip, -0.29),
        stack(0.31, tip, -0.29),
        stack(0.31, tip, 0.29),
        stack(-0.31, tip, 0.29),
        0x9fb9de,
      );
      line(-w, w, depth + 0.06, eave - 0.19, 0x1b1725);
    }
    glow(p(0, 0.38, depth + 0.41), w * 4.5, 0.17);
    stamp(x - 1, z + 2, w * 2.65, w * 3.3, false, 0.98, 0.42);
    stamp(x + sin(a) * depth, z + cos(a) * depth, w * 2.15, w * 2.15, true, 0.72);
    occupied.push([x, z, lot]);
  }
  chalet(-7.3, -83, 1.36, true);
  chalet(-10.8, -85, 2.1);
  chalet(-13.4, -36, 2.7);
  chalet(14.5, -43, 2.5);
  for (let i = 0; i < 600; i++) {
    const a = (random() - 0.5) * (i < 300 ? 1.74 : 3.95);
    const radius = 51 + random() * 100,
      x = sin(a) * radius,
      z = -cos(a) * radius;
    const w = 1.48 + random() * 1.03;
    if (occupied.some(([hx, hz, r]) => (hx - x) ** 2 + (hz - z) ** 2 < (r + 1.8 * w) ** 2)) continue;
    if (sin(z * 0.15 + x * 0.08) + cos(x * 0.094 - z * 0.061) < -0.64) continue;
    chalet(x, z, w);
    if (occupied.length >= 114) break;
  }
  for (let i = 0; i < 38; ++i) {
    const z = -18 - 3.1 * i,
      x = 6 * sin(z * 0.15) + 1.5,
      y = height(x, z);
    if (occupied.some(([hx, hz, r]) => (hx - x) ** 2 + (hz - z) ** 2 < r * r)) continue;
    quad([x - 0.05, y - 0.2, z], [x + 0.05, y - 0.2, z], [x + 0.05, y + 1.6, z], [x - 0.05, y + 1.6, z], 0x1a1931);
    quad(
      [x - 0.13, y + 1.5, z],
      [x + 0.13, y + 1.5, z],
      [x + 0.13, y + 1.79, z],
      [x - 0.13, y + 1.79, z],
      0xffe499,
    );
    quad(
      [x - 0.19, y + 1.79, z],
      [x + 0.19, y + 1.79, z],
      [x + 0.12, y + 1.88, z],
      [x - 0.12, y + 1.88, z],
      0x22334f,
    );
    glow([x, y + 1.65, z + 0.1], 3.6, 0.87);
    stamp(x, z, 2.15, 2.26, true, 0.92);
  }
  const buildings = new THREE.BufferGeometry();
  buildings.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  buildings.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  scene.add(
    new THREE.Mesh(buildings, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })),
  );
  const lights = new THREE.BufferGeometry();
  lights.setAttribute("position", new THREE.Float32BufferAttribute(lamps, 3));
  lights.setAttribute("emission", new THREE.Float32BufferAttribute(attrs, 2));
  scene.add(
    new THREE.Points(
      lights,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
      attribute vec2 emission;
      varying float intensity;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        intensity=emission.y;
        mv.xyz*=1.-.84/max(1.,-mv.z);
        gl_PointSize=clamp(800.*emission.x/max(1.,-mv.z),4.,165.);
        gl_Position=projectionMatrix*mv;
      }`,
        fragmentShader: /* glsl */ `
      varying float intensity;
      void main() {
        float r=length(gl_PointCoord-.5);
        gl_FragColor = vec4(1., .53, .17, intensity*(exp(-r*8.) + exp(-r*48.)));
      }`,
      }),
    ),
  );
  return occupied;
}

export function createValley(scene: THREE.Scene, random: Rand) {
  const { map, stamp } = groundLight();
  snowyHills(scene, map);
  const houses = village(scene, random, stamp);
  pines(scene, random, houses, stamp);
}
