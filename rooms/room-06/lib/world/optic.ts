import * as THREE from "three";
import { SEA, seaUniforms, U } from "./shared";

type Cubes = { lit: THREE.Texture; dark: THREE.Texture };

/** The Fresnel lens. Each pixel bends the line of sight three times, once per colour, and asks whether it meets the flame. */
export function opticGlass(cubes: Cubes) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    uniforms: { ...seaUniforms, uLit: { value: cubes.lit }, uNight: { value: cubes.dark } },
    vertexShader: `varying vec3 vW, vN; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${SEA}
      uniform samplerCube uLit, uNight; varying vec3 vW, vN;
      vec3 room(vec3 d) { return textureCube(uLit, vec3(d.x, d.yz)).rgb * uLamp + textureCube(uNight, d).rgb * (1. - uLamp) * 1.4; }
      void main() {
        vec3 v = normalize(uCam - vW), n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
        vec3 c = vec3(0., LAMP_Y, 0.), hot = vec3(0.), soft = vec3(0.);
        for (int i = 0; i < 3; i++) {
          vec3 r = refract(-v, n, 1. / (1.47 + float(i) * .028)); vec3 to = c - vW; float along = dot(to, r);
          float miss = length(to - r * along); vec3 one = vec3(i == 0, i == 1, i == 2);
          hot += one * smoothstep(.26, .05, miss) * step(0., along); soft += one * exp(-miss * 2.6);
        }
        float f = .04 + .75 * pow(1. - max(dot(n, v), 0.), 4.);
        vec3 through = room(refract(-v, n, 1. / 1.5)) * vec3(.80, .93, .90), mirror = room(reflect(-v, n));
        vec3 l = mix(through * .75, mirror, f);
        l += LAMPLIGHT * uLamp * (hot * 6.5 + soft * .55 + .03);
        l += vec3(.02, .10, .13) * uDark * pow(1. - max(dot(n, v), 0.), 2.) * .6 + uVisitorColor * uVisitor.w * f * .5;
        gl_FragColor = vec4(l, clamp(.34 + f + dot(hot, vec3(.3)) * uLamp, 0., 1.));
      }`,
  });
}

/** The window panes: a faint picture of the lit room, and what has grown along the edges. */
export function panes(cubes: Cubes) {
  const g = new THREE.CylinderGeometry(5.2, 5.2, 3.62, 132, 1, true, (48 * Math.PI) / 180, (264 * Math.PI) / 180);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...seaUniforms, uLit: { value: cubes.lit } },
    vertexShader: `varying vec3 vW; varying vec2 vUv; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${SEA}
      uniform samplerCube uLit; varying vec3 vW; varying vec2 vUv;
      void main() {
        vec3 v = normalize(uCam - vW), n = -normalize(vec3(vW.x, 0., vW.z)), r = reflect(-v, n);
        // Aim the reflection at where the ray would really hit the far side of the room.
        float b = dot(vW, r), q = dot(vW, vW) - 27.; vec3 hit = vW + r * (-b + sqrt(max(0., b * b - q))); vec3 d = hit - vec3(0., 2.0, 1.9);
        float f = .030 + .8 * pow(1. - max(dot(n, v), 0.), 5.);
        vec3 l = min(textureCube(uLit, d).rgb, vec3(3.)) * f * (uLamp * .8 + uSmall * .1);
        float edge = smoothstep(.10, .0, vUv.y) + smoothstep(.94, 1., vUv.y) * .6; float grime = fbm(vW * 2.6) * fbm(vW * 9.);
        float a = clamp(edge * grime * 2.4 + smoothstep(.36, .60, grime) * .10, 0., .7);
        l += vec3(.10, .16, .12) * a * (.05 + .5 * uLamp + .15 * uSmall);
        gl_FragColor = vec4(l, a);
      }`,
  }));
  mesh.position.y = 2.71;
  mesh.renderOrder = 30;
  return mesh;
}

/** Dust in the lamplight. */
export function dust() {
  const n = 420, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = 4.8 * Math.sqrt(Math.random()), a = Math.random() * 6.28; p.set([Math.cos(a) * r, 0.2 + Math.random() * 4.6, Math.sin(a) * r], i * 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, uPixels: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${SEA} uniform float uPixels; varying float vL;
      void main() { vec3 p = position; float t = uTime * .06; p += .35 * vec3(sin(t * 3. + p.y * 7.), sin(t * 2. + p.x * 5.), cos(t * 2.6 + p.y * 6.)); p.y = mod(p.y - uTime * .012, 4.8) + .1;
        vL = (.10 * uLamp / (1. + dot(p.xz, p.xz) * .12) + beamAt(p) * .16); vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = clamp(uPixels * .0052 / -v.z, 1., 5.); }`,
    fragmentShader: `varying float vL; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(1., .78, .5) * vL * smoothstep(1., .2, r), 1.); }`,
  }));
  points.renderOrder = 25;
  return points;
}

/** Something that shines by itself, in step with the lamps it belongs to. */
export function glowing(strength: number, follow: "lamp" | "small" | "always") {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: { uOn: follow === "lamp" ? U.lamp : follow === "small" ? U.small : { value: 1 }, uTime: U.time },
    vertexShader: `varying vec3 vC, vN, vV; void main() { vC = color.rgb; vec4 v = modelViewMatrix * vec4(position, 1.); vV = -v.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform float uOn; varying vec3 vC, vN, vV; void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vC * (${strength.toFixed(2)} * uOn * (.55 + .6 * f) + .02), 1.); }`,
  });
}
