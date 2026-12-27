/**
 * The great clock: a round window you look out through, with gilded numerals
 * and hands. It reads correctly from the room and, separately, from outside.
 */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { Batch, box, cyl, extrude, romanNumeral, sphere, torus } from "../geom";
import { CLOCK, SUITE } from "../layout";
import { glow } from "../textures";

const NUMERALS = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];

function disc(r: number, depth: number, x = 0, y = 0) {
  const s = new THREE.Shape();
  s.absarc(x, y, r, 0, Math.PI * 2, false);
  return extrude(s, depth, 0, 24);
}

function polygon(points: [number, number][], depth: number) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return extrude(s, depth, 0.004);
}

/** A gilded hand pointing up along +Y from the pivot. */
function handGeometry(kind: "hour" | "minute" | "second") {
  const parts: THREE.BufferGeometry[] = [];
  const d = kind === "second" ? 0.012 : 0.022;
  if (kind === "hour") {
    const L = 1.12;
    parts.push(
      polygon(
        [
          [-0.045, -0.12],
          [0.045, -0.12],
          [0.026, L - 0.42],
          [-0.026, L - 0.42],
        ],
        d,
      ),
    );
    parts.push(torus(0.092, 0.022, 8, 32).translate(0, L - 0.33, 0));
    parts.push(
      polygon(
        [
          [0, L],
          [0.05, L - 0.09],
          [0.13, L - 0.15],
          [0.1, L - 0.25],
          [0.02, L - 0.21],
          [0.03, L - 0.27],
          [-0.03, L - 0.27],
          [-0.02, L - 0.21],
          [-0.1, L - 0.25],
          [-0.13, L - 0.15],
          [-0.05, L - 0.09],
        ],
        d,
      ),
    );
    parts.push(polygon([[-0.022, -0.3], [0.022, -0.3], [0.03, -0.1], [-0.03, -0.1]], d));
    for (const [x, y] of [
      [0, -0.37],
      [-0.065, -0.3],
      [0.065, -0.3],
    ]) {
      parts.push(torus(0.038, 0.014, 6, 20).translate(x, y, 0));
    }
  } else if (kind === "minute") {
    const L = 1.74;
    parts.push(
      polygon(
        [
          [-0.034, -0.14],
          [0.034, -0.14],
          [0.014, L - 0.3],
          [-0.014, L - 0.3],
        ],
        d,
      ),
    );
    parts.push(
      polygon(
        [
          [0, L],
          [0.078, L - 0.26],
          [0.016, L - 0.21],
          [0.014, L - 0.33],
          [-0.014, L - 0.33],
          [-0.016, L - 0.21],
          [-0.078, L - 0.26],
        ],
        d,
      ),
    );
    parts.push(torus(0.05, 0.013, 6, 24).translate(0, L - 0.42, 0));
    parts.push(polygon([[-0.02, -0.34], [0.02, -0.34], [0.028, -0.12], [-0.028, -0.12]], d));
    parts.push(torus(0.085, 0.024, 8, 32, Math.PI * 1.45).rotateZ(Math.PI * 0.775).translate(0, -0.43, 0));
  } else {
    parts.push(box(0.011, 2.1, d).translate(0, 0.66, 0));
    parts.push(disc(0.055, d, 0, -0.34));
  }
  const b = new Batch();
  const holder = new THREE.Group();
  const placeholder = new THREE.MeshBasicMaterial();
  for (const g of parts) b.add(placeholder, g);
  const [merged] = b.build(holder);
  placeholder.dispose();
  return merged.geometry;
}

export interface GreatClock {
  /** Seconds relative to midnight; negative before the new year. */
  setTime(seconds: number): void;
  /** Tint for the glass while fireworks burst outside. */
  flash: THREE.Color;
}

export function buildGreatClock(ctx: BuildContext): GreatClock {
  const { scene, mats } = ctx;
  const { x, y, z, r } = CLOCK;

  const gilt = new THREE.MeshStandardMaterial({
    color: 0xe0b765,
    metalness: 0.85,
    roughness: 0.3,
    emissive: 0x6b4a14,
    emissiveIntensity: 0.3,
  });
  const red = new THREE.MeshStandardMaterial({ color: 0xb3161f, metalness: 0.4, roughness: 0.35, emissive: 0x4a0306 });
  // the hands and hub face the room squarely: polished, they mirror the chandelier into a glare
  const satin = gilt.clone();
  satin.roughness = 0.62;
  satin.metalness = 0.65;

  // Stone ring around the opening, on the room side.
  const surround = new Batch();
  const stones = 32;
  for (let i = 0; i < stones; i++) {
    const a0 = (i / stones) * Math.PI * 2 + 0.006;
    const a1 = ((i + 1) / stones) * Math.PI * 2 - 0.006;
    const s = new THREE.Shape();
    s.absarc(0, 0, r + 0.32, a0, a1, false);
    s.absarc(0, 0, r - 0.01, a1, a0, true);
    surround.add(mats.stone, extrude(s, 0.1, 0.012, 6), {
      p: [x, y, z + 0.04 + (i % 2) * 0.012],
      uv: 0.9,
    });
    surround.add(mats.stoneDark, extrude(s, 0.1, 0.012, 6), { p: [x, y, z - SUITE.wall - 0.04], uv: 0.9 });
  }
  surround.build(scene);

  // Iron frame, shared by both sides of the glass.
  const frame = new Batch();
  const gz = z - 0.14;
  frame.add(mats.iron, torus(r - 0.01, 0.055, 10, 128), { p: [x, y, gz] });
  frame.add(mats.iron, torus(r - 0.56, 0.018, 8, 128), { p: [x, y, gz] });
  frame.add(mats.iron, torus(0.66, 0.012, 8, 72), { p: [x, y, gz] });
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    const inner = 0.2;
    const outer = r - 0.56;
    const mid = (inner + outer) / 2;
    frame.add(mats.iron, box(0.014, outer - inner, 0.016), {
      p: [x + Math.sin(a) * mid, y + Math.cos(a) * mid, gz],
      r: [0, 0, -a],
    });
    // little scrolls between the numerals
    frame.add(mats.iron, torus(0.07, 0.009, 6, 24), {
      p: [x + Math.sin(a) * (r - 0.62), y + Math.cos(a) * (r - 0.62), gz],
    });
  }
  frame.build(scene);

  /** Dial and hands as read by someone standing at +Z of the group. */
  const makeFace = () => {
    const face = new THREE.Group();
    const dial = new Batch();
    dial.add(gilt, torus(r - 0.12, 0.014, 8, 128));
    dial.add(gilt, torus(r - 0.53, 0.011, 8, 128));
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const major = i % 5 === 0;
      const rad = r - 0.085;
      dial.add(gilt, major ? sphere(0.024, 10, 8) : box(0.01, 0.05, 0.012), {
        p: [Math.sin(a) * rad, Math.cos(a) * rad, 0],
        r: [0, 0, -a],
      });
    }
    NUMERALS.forEach((text, i) => {
      const a = (i / 12) * Math.PI * 2;
      const rad = r - 0.325;
      dial.add(gilt, romanNumeral(text, 0.31, 0.022), {
        p: [Math.sin(a) * rad, Math.cos(a) * rad, 0],
        r: [0, 0, -a],
      });
    });
    dial.build(face, { receive: false });

    const hour = new THREE.Mesh(handGeometry("hour"), satin);
    const minute = new THREE.Mesh(handGeometry("minute"), satin);
    const second = new THREE.Mesh(handGeometry("second"), red);
    hour.position.z = 0.05;
    minute.position.z = 0.085;
    second.position.z = 0.115;
    for (const h of [hour, minute, second]) {
      h.castShadow = true;
      face.add(h);
    }
    const hub = new THREE.Mesh(cyl(0.11, 0.13, 0.07, 32).rotateX(Math.PI / 2), satin);
    hub.position.z = 0.13;
    face.add(hub);
    const pin = new THREE.Mesh(sphere(0.045), mats.brass);
    pin.position.z = 0.17;
    face.add(pin);
    return { face, hour, minute, second };
  };

  const inside = makeFace();
  inside.face.position.set(x, y, z - 0.08);
  scene.add(inside.face);

  const outside = makeFace();
  outside.face.position.set(x, y, z - SUITE.wall - 0.08);
  outside.face.rotation.y = Math.PI;
  outside.face.visible = false;
  scene.add(outside.face);

  // Frosted glass.
  const flash = new THREE.Color(0, 0, 0);
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(r, 96),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uFlash: { value: flash } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFlash;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                     mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
          return v;
        }
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float rad = length(p);
          // feathery ice creeping in from the rim, heavier at the sill
          float creep = rad + (fbm(p * 3.5) - 0.5) * 0.55 - p.y * 0.06;
          float rim = smoothstep(0.74, 1.04, creep);
          float ridge = 1.0 - abs(fbm(p * 13.0 + fbm(p * 7.0) * 2.0) * 2.0 - 1.0);
          float crystal = pow(ridge, 7.0);
          float frost = rim * (0.22 + crystal * 0.95) + smoothstep(0.9, 1.0, creep) * 0.18;
          float streak = smoothstep(0.985, 1.0, noise(vec2(p.x * 2.2 + p.y * 2.2, 0.0))) * 0.03;
          float alpha = clamp(frost * 0.72 + 0.018 + streak, 0.0, 0.82);
          vec3 ice = vec3(0.34, 0.45, 0.66) + uFlash * 0.8 + crystal * 0.18;
          gl_FragColor = vec4(ice, alpha);
        }`,
    }),
  );
  glass.position.set(x, y, gz - 0.02);
  glass.renderOrder = 2;
  scene.add(glass);

  // Seen from the town, the face glows.
  const halo = new THREE.Mesh(
    new THREE.CircleGeometry(r - 0.05, 64),
    new THREE.MeshBasicMaterial({
      color: 0xffc36b,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  halo.position.set(x, y, z - SUITE.wall - 0.02);
  halo.rotation.y = Math.PI;
  halo.visible = false;
  scene.add(halo);
  const aura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow(),
      color: 0xffa94a,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  aura.position.set(x, y, z - SUITE.wall - 0.6);
  aura.scale.setScalar(9);
  aura.visible = false;
  scene.add(aura);

  let seconds = -120;
  const turn = (hands: ReturnType<typeof makeFace>) => {
    const day = (((seconds % 43200) + 43200) % 43200);
    const whole = Math.floor(day);
    // the second hand steps, with a little mechanical overshoot
    const f = Math.min(1, (day - whole) * 6);
    const step = whole % 60 - 1 + f + Math.sin(f * Math.PI) * 0.12 * (f < 1 ? 1 : 0);
    hands.hour.rotation.z = -(day / 43200) * Math.PI * 2;
    hands.minute.rotation.z = -((day % 3600) / 3600) * Math.PI * 2;
    hands.second.rotation.z = -(step / 60) * Math.PI * 2;
  };

  ctx.updaters.push(({ outside: isOutside }) => {
    inside.face.visible = !isOutside;
    outside.face.visible = isOutside;
    halo.visible = isOutside;
    aura.visible = isOutside;
  });

  return {
    flash,
    setTime(value) {
      seconds = value;
      turn(inside);
      turn(outside);
    },
  };
}
