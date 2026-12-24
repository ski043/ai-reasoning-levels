// The things in the room that move, shine or appear only in the dark.
import * as THREE from "three";
import { NOISE_GLSL, U, WINDOW } from "./shared";
import { luminousWords } from "./textures";

function glassMaterial(env: THREE.CubeTexture, strength: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uEnv: { value: env }, uLamp: U.lamp, uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube uEnv;
      uniform float uLamp;
      uniform float uStrength;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 v = normalize(vWorld - cameraPosition);
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        float f = pow(1.0 - abs(dot(v, n)), 3.0);
        vec3 r = reflect(v, n);
        vec3 color = textureCube(uEnv, r).rgb * (0.08 + f * 0.9) * (0.15 + 0.85 * uLamp);
        color += vec3(0.05, 0.16, 0.22) * f * 0.7;
        color += vec3(1.0, 0.9, 0.75) * pow(max(dot(r, normalize(vec3(-0.4, 0.8, 0.45))), 0.0), 90.0) * (0.3 + uLamp);
        gl_FragColor = vec4(color * uStrength, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function portholeGlass(env: THREE.CubeTexture, frost: { value: number }) {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(WINDOW.radius, 96),
    new THREE.ShaderMaterial({
      uniforms: { uEnv: { value: env }, uLamp: U.lamp, uFrost: frost, uTime: U.time },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        varying vec2 vDisc;
        void main() {
          vDisc = position.xy / ${WINDOW.radius.toFixed(2)};
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform samplerCube uEnv;
        uniform float uLamp;
        uniform float uFrost;
        uniform float uTime;
        varying vec3 vWorld;
        varying vec2 vDisc;
        ${NOISE_GLSL}
        void main() {
          vec3 v = normalize(vWorld - cameraPosition);
          vec3 n = normalize(vec3(vDisc * 0.1, 1.0));
          float fresnel = pow(1.0 - abs(dot(v, n)), 4.0);
          // blurred: a sharp mirror image here reads as something floating outside
          vec3 color = textureCube(uEnv, reflect(v, n), 4.0).rgb * (0.003 + uLamp * 0.022 + fresnel * 0.18 * uLamp)
            // nose to the glass (or a telescope against it) sees no reflection
            * smoothstep(0.7, 2.2, cameraPosition.z - (${WINDOW.center.z.toFixed(2)}));
          float d = length(vDisc);
          // old salt and a few smears near the edge
          float smear = smoothstep(0.55, 1.0, d) * fbm3(vec3(vDisc * 5.0, 1.0));
          color += vec3(0.01, 0.022, 0.028) * smear * smear * (1.0 + uLamp * 2.0);
          color += vec3(0.02, 0.05, 0.07) * exp(-pow((d - 0.975) * 70.0, 2.0));
          // a soft curved glint
          float arc = exp(-pow((length(vDisc - vec2(0.14, -0.14)) - 0.93) * 24.0, 2.0)) * smoothstep(0.2, 0.9, dot(normalize(vDisc + 1e-4), vec2(-0.7, 0.7)));
          color += vec3(0.05, 0.08, 0.1) * arc * (0.4 + uLamp * 0.6);
          // frost creeping in from the frame
          float crystals = fbm3(vec3(vDisc * 9.0, 2.0)) * 0.6 + pow(vnoise(vec3(vDisc * 38.0, 4.0)), 3.0) * 0.6;
          float reach = smoothstep(1.02 - uFrost * 0.62, 1.04 - uFrost * 0.15, d + (fbm3(vec3(vDisc * 4.0, 7.0)) - 0.5) * 0.45);
          float ice = reach * step(0.001, uFrost);
          color += vec3(0.16, 0.34, 0.42) * ice * crystals * (0.5 + uLamp * 0.4);
          float shade = smoothstep(0.86, 1.0, d) * 0.55;
          gl_FragColor = vec4(color, max(shade, ice * crystals * 0.75));
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  mesh.position.set(0, WINDOW.center.y, -3.44);
  mesh.renderOrder = 5;
  return mesh;
}

/** Painted in luminous paint: a whale among the stars, seen with the lamps out. */
function ceilingStars(geometry: THREE.BufferGeometry) {
  const whale: [number, number][] = [
    [-2.2, 0.5], [-1.5, -0.1], [-0.6, -0.35], [0.4, -0.25], [1.2, 0.15], [1.75, 0.55], [2.35, 0.35], [2.05, 0.85],
    [2.45, 1.3], [1.75, 1.05], [1.35, 0.75], [0.6, 0.95], [-0.5, 1.15], [-1.5, 1.05], [-2.2, 0.5],
  ];
  const segments = whale.slice(1).map((b, i) => new THREE.Vector4(whale[i][0], whale[i][1], b[0], b[1]));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uLamp: U.lamp, uPulse: U.starPulse, uSegments: { value: segments } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uLamp;
        uniform float uPulse;
        uniform vec4 uSegments[${segments.length}];
        varying vec3 vWorld;
        ${NOISE_GLSL}
        void main() {
          float dark = 1.0 - smoothstep(0.0, 0.6, uLamp);
          if (dark <= 0.0) discard;
          vec2 p = vec2(vWorld.x, vWorld.z - 0.1);
          vec3 color = vec3(0.0);
          vec2 cell = floor(p * 6.0);
          vec3 h = hash33(vec3(cell, 3.0));
          if (h.z > 0.66) {
            float d = length(fract(p * 6.0) - 0.2 - h.xy * 0.6) / 6.0;
            float size = 0.008 + 0.012 * hash13(vec3(cell, 9.0));
            color += vec3(0.35, 1.0, 0.75) * smoothstep(size, 0.0, d) * (0.6 + 0.4 * sin(uTime * 1.2 + h.x * 30.0));
          }
          vec2 q = vec2(p.x, -p.y + 0.2) * 1.05;
          for (int i = 0; i < ${segments.length}; i++) {
            vec2 a = uSegments[i].xy, b = uSegments[i].zw;
            vec2 pa = q - a, ba = b - a;
            float line = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
            color += vec3(0.1, 0.5, 0.6) * smoothstep(0.007, 0.0, line) * 0.5;
            color += vec3(0.5, 1.0, 0.9) * (smoothstep(0.04, 0.012, length(pa)) + exp(-dot(pa, pa) * 500.0) * 0.3);
          }
          float eye = length(q - vec2(1.55, 0.3));
          color += vec3(1.0, 0.75, 0.25) * (smoothstep(0.055, 0.02, eye) + exp(-eye * eye * 220.0) * 0.4);
          float wave = 1.0 + uPulse * (1.0 + 1.6 * sin(length(p - vec2(0.0, -3.0)) * 4.0 - uTime * 7.0));
          gl_FragColor = vec4(color * dark * dark * 0.85 * max(wave, 0.0), 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  return mesh;
}

function wallWords() {
  const group = new THREE.Group();
  const make = (lines: string[], w: number, h: number, position: [number, number, number], ry: number) => {
    const material = new THREE.MeshBasicMaterial({
      map: luminousWords(lines, 1024, Math.round((1024 * h) / w)),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(...position);
    mesh.rotation.y = ry;
    group.add(mesh);
    return material;
  };
  const materials = [
    make(["she likes it better", "in the dark"], 1.55, 0.62, [3.592, 2.55, -0.45], -Math.PI / 2),
    make(["now look out of the window"], 1.9, 0.3, [-3.592, 2.78, -0.4], Math.PI / 2),
  ];
  return {
    group,
    update() {
      const opacity = 1 - THREE.MathUtils.smoothstep(U.lamp.value, 0, 0.5);
      for (const m of materials) m.opacity = opacity * 0.75;
    },
  };
}

function needle(length: number, width: number, color: number, tail = 0.2) {
  const shape = new THREE.Shape();
  shape.moveTo(-width, -length * tail);
  shape.lineTo(width, -length * tail);
  shape.lineTo(width * 0.25, length);
  shape.lineTo(-width * 0.25, length);
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
}

function clock() {
  const group = new THREE.Group();
  group.position.set(3.052, 2.0, -2.652);
  group.rotation.y = -Math.PI / 4;
  const hour = needle(0.11, 0.011, 0x1a0f05);
  const minute = needle(0.17, 0.008, 0x1a0f05);
  const second = needle(0.18, 0.004, 0x8a1a10, 0.3);
  hour.position.z = 0.003;
  minute.position.z = 0.006;
  second.position.z = 0.009;
  group.add(hour, minute, second);
  return {
    group,
    update() {
      const now = new Date();
      const s = now.getUTCSeconds() + now.getUTCMilliseconds() / 1000;
      const m = now.getUTCMinutes() + s / 60;
      const h = (now.getUTCHours() % 12) + m / 60;
      second.rotation.z = -(Math.floor(s) / 60) * Math.PI * 2;
      minute.rotation.z = -(m / 60) * Math.PI * 2;
      hour.rotation.z = -(h / 12) * Math.PI * 2;
    },
  };
}

function gauge() {
  const group = new THREE.Group();
  group.position.set(1.9, 1.85, 3.343);
  group.rotation.y = Math.PI;
  const hand = needle(0.15, 0.01, 0x8a1a10, 0.25);
  const hub = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), new THREE.MeshBasicMaterial({ color: 0x3a2a10, side: THREE.DoubleSide }));
  hub.position.z = 0.002;
  group.add(hand, hub);
  // the dial starts lower left and runs 270 degrees clockwise over 0..6 km
  const angle = (km: number) => -(Math.PI * 0.75 + (km / 6) * Math.PI * 1.5) - Math.PI / 2;
  return {
    group,
    update(shake: number) {
      const t = U.time.value;
      const km = 4.012 + Math.sin(t * 0.4) * 0.004 + shake * (Math.sin(t * 17) * 0.25 + Math.sin(t * 7.3) * 0.35);
      hand.rotation.z = angle(km);
    },
  };
}

function tea() {
  const uniforms = { uShake: { value: 0 }, uTime: U.time, uLamp: U.lamp };
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.0445, 48).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 vDisc;
        varying vec3 vWorld;
        void main() {
          vDisc = position.xz / 0.0445;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uShake;
        uniform float uTime;
        uniform float uLamp;
        varying vec2 vDisc;
        varying vec3 vWorld;
        void main() {
          float r = length(vDisc);
          float slope = cos(r * 26.0 - uTime * 24.0) * uShake * (1.0 - r * 0.5);
          vec3 n = normalize(vec3(vDisc.x * slope * 0.6, 1.0, vDisc.y * slope * 0.6));
          vec3 v = normalize(cameraPosition - vWorld);
          vec3 m = reflect(-v, n);
          vec3 color = vec3(0.09, 0.028, 0.004) * (0.06 + uLamp);
          color += vec3(1.0, 0.75, 0.45) * pow(max(dot(m, normalize(vec3(-0.6, 0.7, 0.2))), 0.0), 40.0) * (0.04 + uLamp);
          color += vec3(0.25, 0.14, 0.07) * max(slope, 0.0) * (0.15 + uLamp);
          gl_FragColor = vec4(color, 1.0);
        }`,
    }),
  );
  mesh.position.set(2.99, 0.86, 0.14);
  return { mesh, uniforms };
}

function record() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const disc = (r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, 7);
    ctx.fill();
  };
  disc(128, "#08080a");
  ctx.lineWidth = 1;
  for (let r = 52; r < 124; r += 3) {
    ctx.strokeStyle = r % 9 ? "#16161a" : "#24242a";
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, 7);
    ctx.stroke();
  }
  disc(42, "#7a2018");
  ctx.fillStyle = "#e8c981";
  ctx.font = "italic 15px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("Waltz for M.", 128, 112);
  ctx.fillText("78 rpm", 128, 156);
  disc(4, "#c9a35a");
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.155, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map, roughness: 0.28, metalness: 0.2 }),
  );
  mesh.position.set(2.72, 0.806, 2.62);
  return mesh;
}

export function createProps(env: THREE.CubeTexture, ceilingGeometry: THREE.BufferGeometry | null) {
  const group = new THREE.Group();
  const frost = { value: 0 };
  group.add(portholeGlass(env, frost));

  // the glass dome over the button
  const cloche = new THREE.Group();
  const profile = [[0.155, 0], [0.157, 0.02], [0.152, 0.09], [0.128, 0.15], [0.08, 0.19], [0.02, 0.206], [0.001, 0.207]].map(
    ([r, y]) => new THREE.Vector2(r, y),
  );
  const dome = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), glassMaterial(env, 1));
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.022, 20, 14),
    new THREE.MeshStandardMaterial({ color: 0xd9ac5c, metalness: 1, roughness: 0.3 }),
  );
  knob.position.y = 0.228;
  const foot = new THREE.Mesh(
    new THREE.TorusGeometry(0.156, 0.007, 8, 48).rotateX(Math.PI / 2),
    knob.material,
  );
  cloche.add(dome, knob, foot);
  cloche.position.set(1.92, 0.998, -2.32);
  group.add(cloche);

  const bonsaiDome = new THREE.Mesh(
    new THREE.LatheGeometry(
      [[0.235, 0], [0.235, 0.34], [0.21, 0.45], [0.14, 0.52], [0.05, 0.55], [0.001, 0.552]].map(([r, y]) => new THREE.Vector2(r, y)),
      48,
    ),
    glassMaterial(env, 0.6),
  );
  bonsaiDome.position.set(-3.0, 0.71, -2.1);
  group.add(bonsaiDome);

  if (ceilingGeometry) group.add(ceilingStars(ceilingGeometry));
  const words = wallWords();
  const time = clock();
  const depth = gauge();
  const cup = tea();
  const disc = record();
  group.add(words.group, time.group, depth.group, cup.mesh, disc);

  return {
    group,
    cloche,
    frost,
    record: disc,
    update(shake: number) {
      words.update();
      time.update();
      depth.update(shake);
      cup.uniforms.uShake.value = shake;
    },
  };
}
