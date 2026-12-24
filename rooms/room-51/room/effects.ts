import * as THREE from "three";
import { probeMaterial, roomLight, type Reflections, type RoomProbe } from "./light";

const random = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
};

const BILLBOARD = /* glsl */ `
  vec4 billboard(vec3 centre, vec2 corner) {
    vec4 view = modelViewMatrix * vec4(centre, 1.0);
    view.xy += corner;
    return view;
  }
`;

// ------------------------------------------------------------------ flames

/** Candle flames as upright billboards. Add it to the object that carries the candles, so it swings with them. */
export class Flames {
  readonly mesh: THREE.InstancedMesh;
  readonly level = { value: 1 };
  readonly wind = { value: 0 };

  constructor(at: THREE.Vector3[], size: number) {
    const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.36, 0);
    geometry.setAttribute("seed", new THREE.InstancedBufferAttribute(new Float32Array(at.map((_, i) => i * 7.13 + 1.7)), 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: roomLight.time, uLevel: this.level, uWind: this.wind, uSize: { value: size } },
      vertexShader: /* glsl */ `
        attribute float seed;
        uniform float uSize;
        varying vec2 vUv;
        varying float vSeed;
        ${BILLBOARD}
        void main() {
          vUv = uv;
          vSeed = seed;
          vec3 centre = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec4 view = billboard(centre, vec2(position.x, 0.0) * uSize);
          view.xyz += (viewMatrix * vec4(0.0, position.y * uSize, 0.0, 0.0)).xyz;
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uLevel, uWind;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float t = uTime + vSeed;
          vec2 p = vec2(vUv.x - 0.5, vUv.y - 0.14);
          float h = clamp(p.y / 0.62, 0.0, 1.0);
          p.x += (sin(t * 5.1 + p.y * 6.0) * 0.016 + sin(t * 11.7 + p.y * 13.0) * 0.008 + uWind * 0.35 * h) * h;
          float stretch = 1.0 + 0.07 * sin(t * 6.7) + 0.05 * sin(t * 15.1);
          h = clamp(p.y / (0.60 * stretch * mix(0.4, 1.0, uLevel)), -0.2, 1.4);
          float width = 0.115 * sqrt(clamp(h + 0.12, 0.0, 1.0)) * (1.0 - h * h * 0.96);
          float body = 1.0 - smoothstep(width * 0.55, width + 0.012, abs(p.x));
          body *= smoothstep(-0.12, 0.03, h) * (1.0 - smoothstep(0.82, 1.02, h));
          float core = 1.0 - smoothstep(0.0, width * 0.8 + 0.001, abs(p.x));
          vec3 c = mix(vec3(1.0, 0.34, 0.05), vec3(1.0, 0.80, 0.42), core * smoothstep(0.1, 0.55, h)) * body * 4.6;
          c = mix(c, vec3(0.10, 0.22, 0.9) * body, (1.0 - smoothstep(0.0, 0.2, h)) * 0.75);
          float halo = exp(-dot(p - vec2(0.0, 0.24), p - vec2(0.0, 0.24)) * 26.0);
          c += vec3(1.0, 0.45, 0.13) * halo * 0.20;
          vec2 rim = smoothstep(vec2(0.5), vec2(0.36), abs(vUv - 0.5));
          gl_FragColor = vec4(c * rim.x * rim.y * smoothstep(0.0, 0.15, uLevel) * uLevel, 1.0);
        }
      `,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, at.length);
    at.forEach((p, i) => this.mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p)));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
}

// ------------------------------------------------------------------ fairy lights

export class Bulbs {
  readonly group = new THREE.Group();
  readonly level = { value: 1 };
  /** 0 = steady, 1 = the lights run around the room. */
  readonly show = { value: 0 };
  readonly materials: THREE.Material[] = [];

  constructor(prototype: THREE.Object3D, bulbs: { position: number[]; color: string }[], probe: RoomProbe) {
    prototype.updateWorldMatrix(true, true);
    const inverse = prototype.matrixWorld.clone().invert();
    const next = random(51);
    const turns = bulbs.map((b) => new THREE.Matrix4().compose(new THREE.Vector3(...(b.position as [number, number, number])), new THREE.Quaternion().setFromEuler(new THREE.Euler((next() - 0.5) * 0.35, next() * 6.28, (next() - 0.5) * 0.35)), new THREE.Vector3(1, 1, 1)));
    prototype.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const source = o.material as THREE.MeshStandardMaterial;
      const lit = source.name === "bulb";
      const geometry = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
      geometry.setAttribute("order", new THREE.InstancedBufferAttribute(new Float32Array(bulbs.map((_, i) => i)), 1));
      if (lit) {
        source.roughness = 0.16;
        source.metalness = 0;
        source.color.set("#ffffff");
      }
      const material = probeMaterial(
        source,
        probe,
        lit
          ? (shader) => {
              shader.uniforms.uGlow = this.level;
              shader.uniforms.uShow = this.show;
              shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float order;\nvarying float vOrder;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvOrder = order;");
              shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vOrder;\nuniform float uGlow;\nuniform float uShow;").replace(
                "#include <emissivemap_fragment>",
                `float run = pow(0.5 + 0.5 * sin(vOrder * 1.2566 - uTime * 7.0), 2.0) * 2.2 + 0.12;
                 float beat = mix(0.94 + 0.06 * sin(uTime * 1.3 + vOrder * 2.4), run, uShow);
                 float facing = saturate(dot(normalize(vNormal), normalize(vViewPosition)));
                 totalEmissiveRadiance = mix(vColor.rgb, vec3(1.0, 0.93, 0.8), pow(facing, 4.0) * 0.5) * (0.35 + 1.5 * facing * facing) * uGlow * beat * 1.7;
                 diffuseColor.rgb *= 0.55;`,
              );
            }
          : undefined,
        lit ? "-bulb" : "",
      );
      const mesh = new THREE.InstancedMesh(geometry, material, bulbs.length);
      bulbs.forEach((b, i) => {
        mesh.setMatrixAt(i, turns[i]);
        if (lit) mesh.setColorAt(i, new THREE.Color(b.color));
      });
      mesh.frustumCulled = false;
      this.materials.push(material);
      this.group.add(mesh);
    });
  }
}

// ------------------------------------------------------------------ glass

const REFLECT_VERTEX = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vPos;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** Cut crystal: light is bent through each facet, a little differently for each colour. */
export function crystalMaterial(reflections: Reflections): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uEnv: reflections.cube, uMix: roomLight.mix, uTime: roomLight.time, uStar: roomLight.star },
    vertexShader: REFLECT_VERTEX,
    fragmentShader: /* glsl */ `
      uniform samplerCube uEnv;
      uniform vec3 uMix;
      uniform vec4 uStar;
      varying vec3 vNormalW;
      varying vec3 vPos;
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(vPos - cameraPosition);
        if (dot(n, v) > 0.0) n = -n;
        vec3 a = refract(v, n, 1.0 / 1.50);
        // Bounce once more inside, off an imagined back facet.
        vec3 back = normalize(-n + vec3(0.33, 0.21, -0.27) * sign(fract(sin(dot(n, vec3(12.9, 78.2, 37.7))) * 43.5) - 0.5));
        vec3 r = refract(reflect(a, back), -back, 1.44);
        vec3 g = refract(reflect(a, back), -back, 1.50);
        vec3 b = refract(reflect(a, back), -back, 1.57);
        vec3 inner = reflect(a, back);
        r = length(r) < 0.1 ? inner : r;
        g = length(g) < 0.1 ? inner : g;
        b = length(b) < 0.1 ? inner : b;
        vec3 through = vec3(textureLod(uEnv, r, 1.0).r, textureLod(uEnv, g, 1.0).g, textureLod(uEnv, b, 1.0).b);
        float f = 0.05 + 0.95 * pow(1.0 - max(0.0, dot(-v, n)), 5.0);
        vec3 c = mix(through * 1.5, textureLod(uEnv, reflect(v, n), 0.0).rgb * 1.6, f);
        float flash = pow(max(0.0, dot(reflect(v, n), normalize(vec3(0.2, 1.0, 0.3)))), 24.0);
        c += vec3(1.0, 0.82, 0.55) * flash * (uMix.x * 1.6 + uStar.w * 2.0) + vec3(0.02, 0.022, 0.028);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
}

export function glassMaterial(reflections: Reflections, strength = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uEnv: reflections.cube, uStrength: { value: strength } },
    vertexShader: REFLECT_VERTEX,
    fragmentShader: /* glsl */ `
      uniform samplerCube uEnv;
      uniform float uStrength;
      varying vec3 vNormalW;
      varying vec3 vPos;
      void main() {
        vec3 v = normalize(vPos - cameraPosition);
        vec3 n = normalize(vNormalW);
        if (dot(n, v) > 0.0) n = -n;
        // Old glass is never quite flat.
        n = normalize(n + 0.012 * vec3(sin(vPos.y * 9.0 + vPos.x * 3.0), sin(vPos.x * 8.0), 0.0));
        float f = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(-v, n)), 5.0);
        vec3 c = textureLod(uEnv, reflect(v, n), 0.5).rgb * f * uStrength;
        gl_FragColor = vec4(c + vec3(0.002, 0.003, 0.004), f * 0.55 + 0.012);
      }
    `,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Turns a probe-lit material into gently moving bath water. `ripple` rises with every heavy step outside. */
export function waterMaterial(source: THREE.MeshStandardMaterial, probe: RoomProbe, ripple: { value: number }): THREE.MeshStandardMaterial {
  const material = probeMaterial(
    source,
    probe,
    (shader) => {
      shader.uniforms.uRipple = ripple;
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uRipple;").replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         vec2 q = vWorldPos.xz - vec2(2.75, -1.95);
         float d = length(q) + 0.001;
         float wave = cos(d * 34.0 - uTime * 9.0) * uRipple * 0.5 * exp(-d * 1.2);
         vec2 slope = q / d * wave + vec2(sin(q.y * 9.0 + uTime * 1.1), cos(q.x * 8.0 - uTime * 0.9)) * 0.035;
         normal = normalize(normal + (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz);`,
      );
    },
    "-water",
  );
  material.transparent = true;
  return material;
}

// ------------------------------------------------------------------ air

/** Dust that drifts through the light. */
export function motes(count: number): THREE.Points {
  const next = random(9);
  const position = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    position.set([(next() - 0.5) * 7.4, 0.2 + next() * 3.1, -3 + next() * 6.8], i * 3);
    seed[i] = next() * 100;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: roomLight.time, uMix: roomLight.mix, uHeight: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute float seed;
        uniform float uTime, uHeight;
        uniform vec3 uMix;
        varying vec3 vLight;
        void main() {
          vec3 p = position + vec3(sin(uTime * 0.11 + seed), sin(uTime * 0.07 + seed * 1.7) * 0.7, cos(uTime * 0.09 + seed * 0.6)) * 0.35;
          float nearWindow = exp(-dot(p - vec3(0.0, 1.8, -2.2), p - vec3(0.0, 1.8, -2.2)) * 0.22);
          float nearLamp = exp(-dot(p - vec3(0.0, 2.3, 0.4), p - vec3(0.0, 2.3, 0.4)) * 0.6);
          float nearFire = exp(-dot(p - vec3(2.7, 0.8, 0.1), p - vec3(2.7, 0.8, 0.1)) * 1.2);
          vLight = (vec3(1.0, 0.84, 0.62) * nearWindow * uMix.z + vec3(1.0, 0.76, 0.5) * nearLamp * uMix.x + vec3(1.0, 0.45, 0.16) * nearFire * uMix.y) * (0.5 + 0.5 * sin(uTime * 0.6 + seed * 3.0));
          vec4 view = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = clamp(uHeight * 0.0085 / -view.z, 1.0, 7.0);
          vLight *= smoothstep(0.25, 0.9, -view.z);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vLight;
        void main() {
          float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
          gl_FragColor = vec4(vLight * a * 0.42, 1.0);
        }
      `,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

/** Steam that curls up from the bath. */
export function steam(at: THREE.Vector3): THREE.Mesh {
  const count = 11;
  const geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  geometry.setAttribute("uv", quad.getAttribute("uv"));
  geometry.setAttribute("seed", new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: count }, (_, i) => i / count)), 1));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: roomLight.time, uMix: roomLight.mix, uAt: { value: at } },
      vertexShader: /* glsl */ `
        attribute float seed;
        uniform float uTime;
        uniform vec3 uAt;
        varying vec2 vUv;
        varying float vAge, vSeed;
        void main() {
          float cycle = uTime * 0.085 + seed;
          vAge = fract(cycle);
          vSeed = seed * 31.0 + floor(cycle);
          vUv = uv;
          float a = vSeed * 2.4;
          vec3 c = uAt + vec3(cos(a) * 0.36 * (1.0 - vAge * 0.4) + sin(uTime * 0.4 + vSeed) * 0.13 * vAge, vAge * 1.35 + 0.08, sin(a) * 0.36 * (1.0 - vAge * 0.4) + cos(uTime * 0.3 + vSeed) * 0.13 * vAge);
          vec4 view = viewMatrix * vec4(c, 1.0);
          float turn = vSeed + uTime * 0.12;
          view.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * (0.45 + vAge * 0.95);
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMix;
        varying vec2 vUv;
        varying float vAge, vSeed;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.54); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec2 p = vUv - 0.5;
          float n = noise(vUv * 3.2 + vSeed * 9.0) * 0.65 + noise(vUv * 7.0 - vSeed * 5.0) * 0.35;
          float a = smoothstep(0.5, 0.05, length(p)) * smoothstep(0.32, 0.85, n) * smoothstep(0.0, 0.18, vAge) * (1.0 - smoothstep(0.35, 1.0, vAge));
          vec3 light = vec3(0.9, 0.78, 0.62) * uMix.x * 0.42 + vec3(1.0, 0.5, 0.2) * uMix.y * 0.12 + vec3(0.8, 0.76, 0.74) * uMix.z * 0.24 + 0.015;
          gl_FragColor = vec4(light, a * 0.24);
        }
      `,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}

// ------------------------------------------------------------------ bursts

interface PaperOptions {
  count: number;
  size: [number, number];
  colours: string[];
  star: boolean;
}

/** A cloud of paper stars or snowflakes that fly, tumble, land on the floor and fade. All motion is computed on the GPU. */
export class PaperBurst {
  readonly mesh: THREE.Mesh;
  readonly #uniforms: Record<string, { value: number }>;

  constructor({ count, size, colours, star }: PaperOptions, launch: (next: () => number) => { from: [number, number, number]; velocity: [number, number, number]; delay: number; drag: number; fall: number }) {
    const next = random(star ? 77 : 33);
    const shape = new THREE.InstancedBufferGeometry();
    const corners: number[] = [0, 0, 0];
    const points = star ? 10 : 6;
    for (let i = 0; i < points; i++) {
      const a = (i / points) * Math.PI * 2 + Math.PI / 2;
      const r = star ? (i % 2 ? 0.42 : 1) : 1;
      corners.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
    shape.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
    shape.setIndex(Array.from({ length: points }, (_, i) => [0, i + 1, ((i + 1) % points) + 1]).flat());
    const from = new Float32Array(count * 3);
    const velocity = new Float32Array(count * 4);
    const look = new Float32Array(count * 4);
    const colour = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const l = launch(next);
      from.set(l.from, i * 3);
      velocity.set([...l.velocity, l.fall], i * 4);
      look.set([size[0] + (size[1] - size[0]) * next() ** 2, l.delay, next() * 100, l.drag], i * 4);
      new THREE.Color(colours[Math.floor(next() * colours.length)]).toArray(colour, i * 3);
    }
    shape.setAttribute("aFrom", new THREE.InstancedBufferAttribute(from, 3));
    shape.setAttribute("aVelocity", new THREE.InstancedBufferAttribute(velocity, 4));
    shape.setAttribute("aLook", new THREE.InstancedBufferAttribute(look, 4));
    shape.setAttribute("aColour", new THREE.InstancedBufferAttribute(colour, 3));
    shape.instanceCount = count;
    this.#uniforms = { uAge: { value: -1 }, uLife: { value: 12 } };
    this.mesh = new THREE.Mesh(
      shape,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...this.#uniforms, uMix: roomLight.mix, uStar: roomLight.star },
        vertexShader: /* glsl */ `
          attribute vec3 aFrom, aColour;
          attribute vec4 aVelocity, aLook;
          uniform float uAge, uLife;
          varying vec3 vColour, vNormalW, vPos;
          mat3 turn(vec3 a, float s) {
            a = normalize(a);
            float c = cos(s), t = 1.0 - c, n = sin(s);
            return mat3(t*a.x*a.x+c, t*a.x*a.y+n*a.z, t*a.x*a.z-n*a.y, t*a.x*a.y-n*a.z, t*a.y*a.y+c, t*a.y*a.z+n*a.x, t*a.x*a.z+n*a.y, t*a.y*a.z-n*a.x, t*a.z*a.z+c);
          }
          void main() {
            float t = uAge - aLook.y;
            float seed = aLook.z;
            // Air drag: fast at first, then a slow flutter down.
            float k = aLook.w;
            vec3 p = aFrom + aVelocity.xyz * (1.0 - exp(-k * t)) / k;
            float sink = aVelocity.w * max(0.0, t - (1.0 - exp(-k * t)) / k);
            p.y -= sink;
            float air = smoothstep(0.02, 0.35, p.y);
            p.xz += vec2(sin(t * 1.7 + seed), cos(t * 1.4 + seed * 1.3)) * 0.14 * min(t, 1.0);
            p.xz = clamp(p.xz, vec2(-3.9, -3.1), vec2(3.9, 4.1));
            p.y = clamp(p.y, 0.015 + 0.02 * fract(seed), 3.54);
            float spin = mix(0.0, t * (2.0 + fract(seed * 3.7) * 5.0), 1.0);
            mat3 r = turn(vec3(sin(seed), cos(seed * 2.0), sin(seed * 3.0)), spin);
            mat3 flat_ = turn(vec3(1.0, 0.0, 0.02), 1.5708) * turn(vec3(0.0, 0.0, 1.0), seed);
            vec3 local = position * aLook.x * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(uLife - 2.5, uLife, uAge + fract(seed) * 1.2));
            local = mix(flat_ * local, r * local, step(0.03, air));
            vNormalW = mix(vec3(0.0, 1.0, 0.0), r * vec3(0.0, 0.0, 1.0), step(0.03, air));
            vColour = aColour;
            vPos = p;
            gl_Position = t < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p + local, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uMix;
          uniform vec4 uStar;
          varying vec3 vColour, vNormalW, vPos;
          void main() {
            vec3 v = normalize(cameraPosition - vPos);
            vec3 n = normalize(vNormalW);
            if (dot(n, v) < 0.0) n = -n;
            vec3 toLamp = vec3(0.0, 2.5, 0.4) - vPos;
            vec3 toStar = uStar.xyz - vPos;
            float lamp = (0.35 + 0.65 * abs(dot(n, normalize(toLamp)))) / (1.0 + dot(toLamp, toLamp) * 0.22) * uMix.x;
            float star = (0.4 + 0.6 * abs(dot(n, normalize(toStar)))) / (0.6 + dot(toStar, toStar) * 0.3) * uStar.w;
            float glint = pow(max(0.0, dot(reflect(-v, n), normalize(toStar))), 22.0) * (uStar.w * 3.0 + uMix.x);
            vec3 c = vColour * (lamp * 0.9 + star * 1.5 + 0.12 * uMix.z + 0.03) + (vColour * 0.6 + 0.4) * glint;
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Seconds since the burst began; negative hides it. */
  setAge(age: number, life: number) {
    this.mesh.visible = age >= 0 && age < life;
    this.#uniforms.uAge.value = age;
    this.#uniforms.uLife.value = life;
  }
}

/** Plaster dust that falls from the ceiling with each heavy step. */
export class Dust {
  readonly points: THREE.Points;
  readonly #start = { value: -99 };

  constructor(count: number) {
    const next = random(4);
    const position = new Float32Array(count * 3);
    const look = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const line = Math.floor(next() * 7);
      position.set([(next() - 0.5) * 7.6, 3.5, -2.9 + line * 1.05 + (next() - 0.5) * 0.16], i * 3);
      look.set([next() * 0.5, 0.35 + next() * 0.9, next() * 6.28], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("look", new THREE.BufferAttribute(look, 3));
    this.points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: roomLight.time, uStart: this.#start, uMix: roomLight.mix },
        vertexShader: /* glsl */ `
          attribute vec3 look;
          uniform float uTime, uStart;
          varying float vAlpha;
          void main() {
            float t = uTime - uStart - look.x;
            vec3 p = position;
            p.y -= t * look.y + t * t * 0.18;
            p.xz += vec2(sin(t * 1.6 + look.z), cos(t * 1.3 + look.z)) * 0.07 * t;
            vAlpha = t < 0.0 || p.y < 0.0 ? 0.0 : smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(1.4, 3.2, t));
            vec4 view = viewMatrix * vec4(p, 1.0);
            gl_Position = vAlpha <= 0.0 ? vec4(2.0) : projectionMatrix * view;
            gl_PointSize = clamp((9.0 + 9.0 * fract(look.z * 7.0)) / -view.z, 1.0, 9.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uMix;
          varying float vAlpha;
          void main() {
            float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
            gl_FragColor = vec4(vec3(0.8, 0.68, 0.5) * (0.12 + uMix.x * 0.4 + uMix.z * 0.15), a * vAlpha * 0.6);
          }
        `,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }

  fall() {
    this.#start.value = roomLight.time.value;
  }
}
