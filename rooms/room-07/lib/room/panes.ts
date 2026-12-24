import * as THREE from "three";
import { BEAMS, NOISE, REFLECT, WATER } from "./glsl.ts";
import type { Interior } from "./interior.ts";
import { LIGHTING } from "./interior.ts";
import { lathe } from "./shapes.ts";
import { uniforms } from "./shared.ts";

const SILL = 0.8;
const TOP = 4.02;

/** The ring of diamond panes. You notice it only where it is old: haze by the bars, runs of lime, a mirror image of the lamp. */
export function windowRing(interior: Interior): THREE.Mesh {
  const geometry = lathe([[5.025, SILL], [5.025, TOP]], 144);
  const material = new THREE.ShaderMaterial({
    name: "window",
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() { vPos = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      uniform vec4 uKnock;
      ${NOISE}
      ${BEAMS}
      ${WATER}
      ${REFLECT}
      uniform vec3 uSea;
      uniform float uOutside;
      void main() {
        vec3 v = normalize(cameraPosition - vPos);
        vec3 n = -normalize(vec3(vPos.x, 0.0, vPos.z));
        if (uOutside > 0.5) n = -n;
        float az = atan(-vPos.z, vPos.x) * 57.29578, h = (vPos.y - ${SILL.toFixed(2)}) / ${(TOP - SILL).toFixed(2)};
        // Distance to the nearest bar, in metres. Two families of helices cross every 30 degrees.
        vec2 lattice = abs(fract(vec2(az - h * 30.0, az + h * 30.0) / 30.0 + 0.5) - 0.5) * 30.0 * 0.0873 * 0.776;
        float bar = min(lattice.x, lattice.y);
        vec2 q = vec2(az * 0.0873, vPos.y);
        vec2 cell = floor(vec2(az - h * 30.0, az + h * 30.0) / 30.0 + 0.5);
        // Old sheet glass is never quite flat, and no two panes sit alike.
        vec2 wave = vec2(noise2(q * 3.1 + cell * 7.0), noise2(q * 3.1 + 40.0 + cell * 5.0)) - 0.5;
        vec3 t = normalize(vec3(-n.z, 0.0, n.x));
        vec3 m = normalize(n + (t * (wave.x * 0.012 + (hash12(cell) - 0.5) * 0.012) + vec3(0.0, wave.y * 0.010 + (hash12(cell + 9.0) - 0.5) * 0.012, 0.0)));
        float nv = clamp(dot(m, v), 0.0, 1.0);
        float fresnel = 0.013 + 0.6 * pow(1.0 - nv, 5.0);
        vec3 r = reflect(-v, m);
        // What stands right under the lamp would show as a ring on the glass. Leave it out.
        vec3 glassy = room(vPos, r, 0.04) * 1.5 * smoothstep(-0.80, -0.45, normalize(onWalls(vPos, r)).y) * smoothstep(0.92, 0.70, normalize(onWalls(vPos, r)).y);
        // The lens itself is not in the recorded reflections: put its mirror image back.
        vec3 o = vPos - LENS;
        float s = max(-dot(o.xz, r.xz) / max(dot(r.xz, r.xz), 1e-3), 0.0);
        vec3 near = o + r * s;
        float y = near.y;
        float girth = y > 0.52 ? 0.90 - 0.43 * pow((y - 0.52) / 0.9, 1.65) : y < -0.52 ? 0.90 - 0.23 * pow((-0.52 - y) / 0.67, 1.6) : 0.90;
        float aside = length(near.xz), soft = 0.02 + 0.5 * fwidth(aside);
        float barrel = smoothstep(girth + soft, girth - soft, aside) * smoothstep(-1.24, -1.18, y) * smoothstep(1.46, 1.40, y);
        // Rings on the drum, stacked prisms above and below it.
        float rho = abs(y) < 0.52 ? length(vec2(aside, y)) * 23.0 : y * 14.0;
        float lines = pow(0.5 + 0.5 * sin(rho * 6.2832), 6.0) * (1.0 - smoothstep(0.2, 0.6, fwidth(rho)));
        float round_ = sqrt(max(1.0 - aside * aside / (girth * girth), 0.0));
        glassy += uLampTint * uLamp * (barrel * (0.03 + 0.09 * round_ + 0.14 * lines) + exp(-aside * aside * 90.0) * exp(-y * y * 26.0) * 2.4);
        if (uOutside > 0.5) glassy *= 0.35;
        // Lime in the corners, and where water once ran.
        float haze = exp(-bar * 26.0) * (0.35 + 0.65 * noise2(q * 9.0)) + exp(-bar * 9.0) * 0.16 * fbm2(q * 5.0);
        float runs = smoothstep(0.58, 0.9, noise2(vec2(q.x * 26.0, q.y * 0.9))) * smoothstep(0.6, 0.0, h) * 0.012;
        float film = clamp(haze * 0.30 + runs, 0.0, 0.5);
        vec3 lit = (uSea * 0.8 + uLampTint * uLamp * 0.10) * vec3(0.62, 0.72, 0.66);
        // When something very large leans on the glass, it rings.
        float knock = exp(-uKnock.w * 1.4) * sin(length(vPos - uKnock.xyz) * 16.0 - uKnock.w * 34.0) * smoothstep(3.0, 0.0, length(vPos - uKnock.xyz));
        vec3 colour = glassy * fresnel + lit * film + vec3(0.25, 0.4, 0.42) * max(knock, 0.0) * 0.05;
        float cover = clamp(fresnel + film, 0.0, 1.0);
        // From outside there is water before the glass, and light in the water.
        if (uOutside > 0.5) colour = throughWater(colour / max(cover, 1e-3), vPos) * cover;
        gl_FragColor = vec4(colour, cover);
      }
    `,
    uniforms: uniforms({ uOutside: interior.outside, uKnock: { value: new THREE.Vector4(0, 0, 0, 99) } }),
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return mesh;
}

/** Lamp chimneys, the bottle with the ship in it, the vials on the sill. */
export function smallGlass(interior: Interior, parts: { geometry: THREE.BufferGeometry; atlas: number }[]): THREE.Group {
  const group = new THREE.Group();
  for (const { geometry, atlas } of parts) {
    const material = new THREE.ShaderMaterial({
      name: "small glass",
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec2 light;
        attribute vec4 tint;
        varying vec3 vPos;
        varying vec3 vNor;
        varying vec2 vLight;
        varying vec4 vTint;
        void main() { vPos = position; vNor = normal; vLight = light; vTint = tint; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        varying vec3 vNor;
        varying vec2 vLight;
        varying vec4 vTint;
        ${NOISE}
        ${BEAMS}
        ${WATER}
        ${REFLECT}
        #define FINE
        ${LIGHTING}
        void main() {
          vec3 v = normalize(cameraPosition - vPos), n = normalize(vNor);
          if (dot(n, v) < 0.0) n = -n;
          float nv = clamp(dot(n, v), 0.0, 1.0);
          float fresnel = 0.05 + 0.95 * pow(1.0 - nv, 4.0);
          Lit lit = lightUp(vPos, v, n, n, vLight, vec3(0.05), 0.06);
          float stain = 1.0 - min(vTint.r, min(vTint.g, vTint.b));
          vec3 colour = room(vPos, reflect(-v, n), 0.03) * fresnel * 1.4 + lit.gloss * 1.6;
          colour += vTint.rgb * stain * lit.diffuse * (0.35 + 0.9 * pow(1.0 - nv, 2.0)) * 0.55;
          float cover = clamp(fresnel * 0.55 + stain * (0.28 + 0.5 * pow(1.0 - nv, 2.0)), 0.0, 0.95);
          gl_FragColor = vec4(colour, cover);
        }
      `,
      uniforms: uniforms({ ...interior.lightUniforms(atlas) }),
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 24;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}
