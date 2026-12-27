/** Falling snow. Hold time still and walk into it: it parts around you. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { sky } from "../exterior/shared";
import { mulberry32 } from "../util/random";

interface Layer {
  count: number;
  min: [number, number, number];
  size: [number, number, number];
  flake: number;
  seed: number;
}

export function buildSnow(ctx: BuildContext) {
  const freeze = { value: 0 };
  const eye = { value: new THREE.Vector3() };
  const real = { value: 0 };
  const layers: Layer[] = [
    { count: 4200, min: [-14, -8, -18], size: [32, 20, 22], flake: 0.026, seed: 1 },
    // thick about the balcony
    { count: 1500, min: [4.6, -1, -10], size: [8, 7, 13], flake: 0.018, seed: 2 },
    { count: 5200, min: [-70, -34, -110], size: [140, 66, 95], flake: 0.085, seed: 3 },
  ];
  for (const layer of layers) {
    const rand = mulberry32(layer.seed);
    const position = new Float32Array(layer.count * 3);
    const data = new Float32Array(layer.count * 4);
    for (let i = 0; i < layer.count; i++) {
      position.set([rand(), rand(), rand()], i * 3);
      data.set([rand(), rand(), rand(), rand()], i * 4);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("aData", new THREE.BufferAttribute(data, 4));
    const points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: sky.time,
          uScale: sky.scale,
          uFlash: sky.flash,
          uReal: real,
          uFreeze: freeze,
          uEye: eye,
          uMin: { value: new THREE.Vector3(...layer.min) },
          uBox: { value: new THREE.Vector3(...layer.size) },
          uFlake: { value: layer.flake },
        },
        vertexShader: /* glsl */ `
          attribute vec4 aData;
          uniform float uTime, uScale, uFreeze, uFlake, uReal;
          uniform vec3 uMin, uBox, uEye, uFlash;
          varying float vAlpha;
          varying vec3 vColor;
          void main() {
            vec3 p = position * uBox;
            float speed = 0.34 + aData.x * 0.5;
            p.y -= uTime * speed;
            p.x += sin(uTime * (0.3 + aData.y * 0.6) + aData.z * 30.0) * 0.45 + uTime * 0.11;
            p.z += cos(uTime * (0.25 + aData.z * 0.5) + aData.y * 30.0) * 0.4;
            p = uMin + mod(p, uBox);

            // while time stands still the flakes make way for whoever walks by
            vec3 away = p - uEye;
            away.y *= 0.7;
            float d = length(away);
            float push = uFreeze * (1.0 - smoothstep(0.15, 1.05, d));
            p += normalize(away + 1e-4) * push * 0.62;

            bool indoors = abs(p.x) < 5.34 && abs(p.z) < 4.54 && p.y < 7.5 && p.y > -34.0;
            vec4 mv = viewMatrix * vec4(p, 1.0);
            float px = uFlake * (0.6 + aData.w * 0.9) * uScale / -mv.z;
            vec3 edge = (p - uMin) / uBox;
            float soft = smoothstep(0.0, 0.06, edge.y) * smoothstep(1.0, 0.9, edge.y);
            float twinkle = 0.75 + 0.25 * sin(uReal * 3.0 + aData.z * 60.0);
            vAlpha = min(1.0, px / 1.6) * soft * mix(0.85, twinkle, uFreeze);
            // flakes right at the lens would be blots
            vAlpha *= smoothstep(0.12, 0.6, -mv.z);
            vec3 base = vec3(0.56, 0.66, 0.86) + uFlash * 0.55;
            base += vec3(0.55, 0.36, 0.14) * uFreeze * step(0.86, aData.w) * twinkle;
            base += vec3(0.6, 0.75, 1.0) * push * 1.6;
            vColor = base * (1.0 + uFreeze * 0.35);
            gl_PointSize = indoors ? 0.0 : clamp(px, 1.0, 18.0);
            gl_Position = indoors ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying float vAlpha;
          varying vec3 vColor;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.12, d) * vAlpha;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vColor, a);
          }`,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 5;
    ctx.scene.add(points);
  }
  ctx.updaters.push(({ camera, freeze: f, rt }) => {
    eye.value.copy(camera.position);
    freeze.value = f;
    real.value = rt;
  });
}
