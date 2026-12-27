// The kind eyes: a glossy sphere with a warm iris that follows the viewer, smiling lids
// with a fine gold rim, a soft catch light and slow blinks.
import * as THREE from 'three';
import { EYE_R, ROOT_Z, eyeAnchor } from './anatomy';
import { LIGHT_GLSL, NOISE_GLSL, type LightUniforms } from './shared';

const vertex = /* glsl */ `
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vWorld;
void main() {
  vLocal = normalize(position);
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragment = /* glsl */ `
uniform vec3 uGaze;
uniform float uBlink;
uniform float uSide;
uniform float uAlpha;
uniform float uSong;
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vWorld;
${NOISE_GLSL}
${LIGHT_GLSL}
void main() {
  vec3 p = normalize(vLocal);
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);
  float ndv = clamp(dot(N, V), 0.0, 1.0);

  vec3 g = normalize(uGaze);
  float a = acos(clamp(dot(p, g), -1.0, 1.0));
  vec3 bx = normalize(cross(vec3(0.0, 1.0, 0.0), g));
  vec3 by = cross(g, bx);
  float ang = atan(dot(p, by), dot(p, bx));
  float fw = fwidth(a) + 0.006;

  // Sclera: dusky blue with a pale sliver close to the iris so the gaze reads from afar.
  vec3 col = mix(vec3(0.16, 0.22, 0.34), vec3(0.012, 0.018, 0.04), smoothstep(0.62, 1.05, a));

  // Iris: warm amber fading to deep sea green, with fine fibres.
  float fibres = wNoise(vec3(cos(ang) * 11.0, sin(ang) * 11.0, a * 7.0));
  float t = smoothstep(0.26, 0.6, a);
  vec3 iris = mix(vec3(1.15, 0.5, 0.09), vec3(0.03, 0.3, 0.33), smoothstep(0.2, 0.85, t));
  iris *= 0.5 + 0.95 * fibres;
  iris += vec3(1.5, 0.8, 0.22) * exp(-pow((a - 0.31) / 0.045, 2.0)) * (0.9 + 0.5 * uSong);
  iris *= 1.0 - 0.75 * smoothstep(0.52, 0.62, a);
  col = mix(col, iris, 1.0 - smoothstep(0.62 - fw, 0.62 + fw, a));
  col = mix(col, vec3(0.002, 0.003, 0.008), 1.0 - smoothstep(0.285 - fw, 0.285 + fw, a));

  // Lids in the plane of the eye; x runs toward the snout.
  float x = p.x * uSide;
  float y = p.y;
  float shut = -0.23 - 0.05 * x * x;
  float upper = mix(0.6 - 0.98 * x * x + 0.06 * x, shut, uBlink);
  float lower = mix(-0.47 + 0.24 * x * x + 0.06 * x, shut, uBlink);
  upper = max(upper, shut);
  lower = min(lower, shut);

  // Shade of the upper lid falling on the eye.
  col *= 1.0 - 0.72 * smoothstep(0.24, 0.0, upper - y);
  col *= 1.0 - 0.35 * smoothstep(0.14, 0.0, y - lower);

  // Catch lights keep the eye alive; they stay above the pupil.
  vec3 h1 = normalize(g + vec3(-0.2 * uSide, 0.24, 0.02));
  vec3 h2 = normalize(g + vec3(0.19 * uSide, -0.14, 0.0));
  float c1 = 1.0 - smoothstep(0.055, 0.125, length(p - h1));
  float c2 = 1.0 - smoothstep(0.018, 0.052, length(p - h2));
  float open = step(y, upper) * step(lower, y);
  col += vec3(2.6, 3.0, 3.6) * c1 * open * (0.8 + 0.2 * smoothstep(5.0, 30.0, dist));
  col += vec3(1.8, 1.4, 1.0) * c2 * open;

  // Cornea picks up the sky and the city.
  vec3 R = reflect(-V, N);
  col += mix(vec3(0.16, 0.08, 0.05), vec3(0.06, 0.12, 0.3), smoothstep(-0.3, 0.6, R.y)) * pow(1.0 - ndv, 2.0);

  // Lid skin.
  float aaY = fwidth(y) + 0.008;
  float lid = max(smoothstep(upper - aaY, upper + aaY, y), 1.0 - smoothstep(lower - aaY, lower + aaY, y));
  // Matched to the head around it, so the eye sits in skin rather than in a porthole.
  vec3 skin = vec3(0.025, 0.058, 0.16) * nightLight(N) * 1.35 + vec3(0.014, 0.04, 0.11);
  skin *= 0.86 + 0.28 * wNoise(p * 9.0);
  skin += vec3(0.07, 0.26, 0.85) * pow(1.0 - ndv, 2.2) * 0.75;
  float fold = exp(-pow((y - upper - 0.17) / 0.03, 2.0)) + 0.6 * exp(-pow((y - lower + 0.15) / 0.028, 2.0));
  skin *= 1.0 - 0.6 * clamp(fold, 0.0, 1.0);
  skin += vec3(0.02, 0.05, 0.12) * exp(-pow((y - upper - 0.07) / 0.05, 2.0));
  col = mix(col, skin, lid);

  // Gold eyeliner along the upper lid, a paler line below.
  float liner = exp(-pow((y - upper) / (0.026 + aaY), 2.0));
  float lower2 = exp(-pow((y - lower) / (0.016 + aaY), 2.0));
  float ends = smoothstep(1.0, 0.82, abs(x));
  col += vec3(1.0, 0.64, 0.23) * liner * ends * 1.1;
  col += vec3(0.28, 0.42, 0.7) * lower2 * ends * 0.5;

  // The rim of the ball sinks into the shadow of the socket.
  col *= 1.0 - 0.6 * smoothstep(0.62, 0.3, p.z) * (1.0 - 0.8 * lid);

  gl_FragColor = vec4(col, uAlpha);
}
`;

export interface Eye {
  mesh: THREE.Mesh;
  /** Places the eye on the head bone and turns the iris toward the viewer. */
  pose(headPos: THREE.Vector3, headQuat: THREE.Quaternion, scale: number, viewer: THREE.Vector3, dt: number): void;
  uniforms: { uBlink: { value: number }; uGaze: { value: THREE.Vector3 } };
}

export function createEyes(
  light: LightUniforms,
  shared: { uAlpha: { value: number }; uSong: { value: number } },
): { eyes: Eye[]; dispose(): void } {
  const geometry = new THREE.SphereGeometry(EYE_R, 56, 40);
  const materials: THREE.ShaderMaterial[] = [];
  const eyes: Eye[] = ([1, -1] as const).map((side) => {
    const anchor = eyeAnchor(side);
    const z = anchor.normal.clone();
    const y = new THREE.Vector3(0, 1, 0).addScaledVector(z, -z.y).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    const base = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const offset = anchor.center.clone().sub(new THREE.Vector3(0, 0, ROOT_Z));
    const uniforms = {
      ...light,
      uGaze: { value: new THREE.Vector3(0, 0, 1) },
      uBlink: { value: 0 },
      // Eye-local +x points to the snout on the right eye and to the tail on the left one.
      uSide: { value: side === 1 ? -1 : 1 },
      uAlpha: shared.uAlpha,
      uSong: shared.uSong,
    };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment });
    materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    const toViewer = new THREE.Vector3();
    const inv = new THREE.Quaternion();
    const gaze = new THREE.Vector3(0, 0, 1);
    return {
      mesh,
      uniforms,
      pose(headPos, headQuat, scale, viewer, dt) {
        mesh.position.copy(offset).multiplyScalar(scale).applyQuaternion(headQuat).add(headPos);
        mesh.quaternion.copy(headQuat).multiply(base);
        mesh.scale.setScalar(scale);
        inv.copy(mesh.quaternion).invert();
        toViewer.copy(viewer).sub(mesh.position).applyQuaternion(inv).normalize();
        // Clamp so the iris never slides under the lids.
        const lateral = Math.hypot(toViewer.x, toViewer.y);
        const maxLat = 0.34;
        const k = lateral > maxLat || toViewer.z < 0 ? maxLat / Math.max(lateral, 1e-4) : 1;
        toViewer.x *= k;
        toViewer.y *= k * 0.65;
        toViewer.z = Math.sqrt(Math.max(0.05, 1 - toViewer.x * toViewer.x - toViewer.y * toViewer.y));
        gaze.lerp(toViewer, Math.min(1, dt * 7)).normalize();
        uniforms.uGaze.value.copy(gaze);
      },
    };
  });
  return {
    eyes,
    dispose() {
      geometry.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
