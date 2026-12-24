import * as THREE from "three";
import { growFur, type FurLight } from "./fur";

/**
 * The night porter: a giant tuxedo cat who looks in through the arched window, hands over a gift and leaves.
 *
 *   const porter = new NightPorter(gltf, light);
 *   scene.add(porter.root);
 *   porter.gift.add(box);            // the box stands on the anchor: its bottom centre is the origin, about 0.8 wide, 0.66 high
 *   porter.perform(t, camera.position) // every frame, t = 0 .. NightPorter.duration
 *
 * World: three.js axes, the guest looks along -z, the window is the arch in the wall z = -3.2 .. -3.7.
 */

const { clamp, lerp, degToRad: rad } = THREE.MathUtils;
const V3 = THREE.Vector3;

// ------------------------------------------------------------------ light shared by everything that is not fur

const lightGlsl = /* glsl */ `
#include <common>
uniform vec3 ambient, keyDirection, keyColor, rimDirection, rimColor;
float hash1(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash1(i), hash1(i + vec3(1,0,0)), f.x), mix(hash1(i + vec3(0,1,0)), hash1(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash1(i + vec3(0,0,1)), hash1(i + vec3(1,0,1)), f.x), mix(hash1(i + vec3(0,1,1)), hash1(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

function lightUniforms(light: FurLight) {
  return {
    ambient: light.ambient,
    keyDirection: light.keyDirection,
    keyColor: light.keyColor,
    rimDirection: light.rimDirection,
    rimColor: light.rimColor,
  };
}

// ------------------------------------------------------------------ hat, collar, nose, whiskers

type Finish = {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  rough: number;
  metal?: number;
  /** braid: twisted cord; felt: fuzzy edge; hide: leathery bumps; hair: whiskers; engraved: dark parts of the map lie deeper */
  kind?: "BRAID" | "FELT" | "HIDE" | "HAIR" | "ENGRAVED" | "TONGUE" | "LEATHER" | "PLAIN";
};

type Motion = { time: { value: number }; fold: { value: number }; wall: { value: number } };

function finish(light: FurLight, f: Finish, motion: Motion) {
  return new THREE.ShaderMaterial({
    name: "porter",
    defines: { [f.kind ?? "PLAIN"]: "", ...(f.map ? { MAP: "" } : {}), ...(f.normalMap ? { NORMALS: "" } : {}) },
    uniforms: {
      ...lightUniforms(light),
      ...motion,
      tint: { value: new THREE.Color(f.color ?? "#ffffff") },
      map: { value: f.map ?? null },
      normalMap: { value: f.normalMap ?? null },
      rough: { value: f.rough },
      metal: { value: f.metal ?? 0 },
    },
    vertexShader: /* glsl */ `
      uniform float time, fold;
      attribute float _ao;
      #ifdef HIDE
      attribute vec4 color;
      #endif
      varying vec3 vWorld, vNormalW, vAt, vColor;
      varying vec2 vUvw;
      varying float vAo;
      void main() {
        vec3 p = position;
        vUvw = uv;
        vAo = 1.0; vColor = vec3(1.0);
        #ifdef HIDE
          vAo = _ao; vColor = color.rgb;
        #endif
        #ifdef HAIR
          float s = uv.x * uv.x;
          p.z -= fold * s * 0.75;
          p += vec3(0.2, 1.0, 0.35) * s * (0.018 * sin(time * 1.7 + uv.y * 23.0) + 0.010 * sin(time * 4.3 + uv.y * 57.0));
        #endif
        vAt = position;
        vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${lightGlsl}
      uniform vec3 tint;
      uniform sampler2D map, normalMap;
      uniform float rough, metal, wall;
      varying vec3 vWorld, vNormalW, vAt, vColor;
      varying vec2 vUvw;
      varying float vAo;

      vec3 bump(vec3 N, float height, float strength) {
        vec3 px = dFdx(vWorld), py = dFdy(vWorld);
        float hx = dFdx(height), hy = dFdy(height);
        vec3 r1 = cross(py, N), r2 = cross(N, px);
        float det = dot(px, r1);
        return normalize(abs(det) * N - strength * sign(det) * (hx * r1 + hy * r2));
      }
      float pebble(vec3 p) {                      // leathery cells
        vec3 i = floor(p); float d = 9.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
          vec3 c = i + vec3(x, y, z);
          vec3 q = c + 0.5 + 0.42 * (vec3(hash1(c), hash1(c + 17.1), hash1(c + 41.7)) * 2.0 - 1.0) - p;
          d = min(d, dot(q, q));
        }
        return 1.0 - clamp(d * 1.5, 0.0, 1.0);
      }
      vec3 around(vec3 R, float r) {              // what shines back: the lit room in front, the tree behind, the dark hall
        float k = dot(R, keyDirection), b = dot(R, rimDirection);
        float w = mix(0.03, 0.55, r);
        vec3 c = ambient * (0.75 + 0.55 * R.y);
        c += keyColor * (smoothstep(0.80 - w, 0.80 + w, k) * 0.42 + smoothstep(-0.35, 0.9, k) * 0.055);
        c += rimColor * smoothstep(0.55 - w, 0.65 + w, b) * 0.40;
        return c;
      }
      void main() {
        vec3 N = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 V = normalize(cameraPosition - vWorld), L = keyDirection;
        vec3 base = tint * vColor;
        float r = rough, shade = vAo, m = metal;
        #ifdef MAP
          vec3 tex = texture2D(map, vUvw).rgb;
          base *= tex;
        #endif
        #ifdef NORMALS
          vec3 px = dFdx(vWorld), py = dFdy(vWorld);
          vec2 ux = dFdx(vUvw), uy = dFdy(vUvw);
          vec3 q1 = cross(py, N), q0 = cross(N, px);
          vec3 Tn = q1 * ux.x + q0 * uy.x, Bn = q1 * ux.y + q0 * uy.y;
          float k = inversesqrt(max(max(dot(Tn, Tn), dot(Bn, Bn)), 1e-12));
          vec3 nn = texture2D(normalMap, vUvw * 1.6).xyz * 2.0 - 1.0;
          N = normalize(N * nn.z + (Tn * nn.x + Bn * nn.y) * k * 0.9);
        #endif
        #ifdef BRAID
          float a = vUvw.x * 11.0 + vUvw.y * 3.0;
          float ply = abs(sin(3.14159 * a));
          float yarn = 0.5 + 0.5 * sin(6.28318 * (vUvw.x * 62.0 - vUvw.y * 9.0));
          float far = smoothstep(0.10, 0.45, fwidth(a));
          N = bump(N, (ply * 0.030 + yarn * 0.0035) * (1.0 - far), 1.0);
          shade *= mix(mix(0.18, 1.0, smoothstep(0.0, 0.55, ply)), 0.72, far);
          base *= 0.86 + 0.22 * yarn;
        #endif
        #ifdef ENGRAVED
          float cut = dot(tex, vec3(0.33));
          N = bump(N, cut * 0.018, 1.0);
          float worn = noise(vAt * 9.0) * 0.6 + noise(vAt * 31.0) * 0.4;
          float scratch = noise(vec3(vAt.x * 6.0 + vAt.y * 40.0, vAt.y * 160.0, 3.0));
          r = clamp(r + (worn - 0.5) * 0.35 + (scratch - 0.5) * 0.12 + (1.0 - cut) * 0.25, 0.08, 1.0);
          m *= smoothstep(0.02, 0.25, cut);
        #endif
        #ifdef HIDE
          float cells = pebble(vAt * 52.0);
          N = bump(N, cells * 0.0042 + noise(vAt * 120.0) * 0.0008, 1.0);
          base *= 0.80 + 0.26 * cells;
          shade *= 0.80 + 0.20 * cells;
        #endif
        #ifdef TONGUE
          N = bump(N, noise(vAt * 85.0) * 0.004 - exp(-abs(vAt.x) * 55.0) * 0.012, 1.0);
          shade *= smoothstep(1.02, 1.50, vAt.z) * (0.80 + 0.20 * noise(vAt * 85.0)) * (1.0 - 0.45 * exp(-abs(vAt.x) * 40.0));
        #endif
        #ifdef LEATHER
          // fine grain, a pressed groove along both edges and a waxed thread in it
          float rim2 = min(vUvw.y, 1.0 - vUvw.y);
          float groove = smoothstep(0.045, 0.0, abs(rim2 - 0.215));
          float dash = abs(fract(vUvw.x * 3.6) - 0.5) * 2.0;
          float thread = smoothstep(0.045, 0.015, abs(rim2 - 0.215)) * smoothstep(0.80, 0.66, dash);
          float grain = pebble(vAt * 34.0);
          N = bump(N, grain * 0.0045 - groove * 0.010 + thread * 0.018, 1.0);
          base = mix(base * (0.82 + 0.25 * grain) * (1.0 - 0.45 * groove), vec3(0.62, 0.44, 0.20), thread);
          r = mix(clamp(r + (noise(vAt * 7.0) - 0.5) * 0.25, 0.15, 1.0), 0.7, thread);
        #endif
        #ifdef PLAIN
          float worn = noise(vAt * 14.0);
          r = clamp(r + (worn - 0.5) * 0.18, 0.06, 1.0);
        #endif
        #ifdef HAIR
          if (vWorld.z > wall) discard;
          // thin, translucent, shining along its length
          vec3 T = normalize(cross(N, V));
          float up = smoothstep(0.0, 0.18, vUvw.x);
          vec3 hair = base * (ambient * 0.8 + keyColor * 0.27 * (0.35 + 0.65 * max(dot(N, L), 0.0)) + rimColor * 0.12 * pow(1.0 - abs(dot(N, V)), 1.5));
          gl_FragColor = vec4(hair * mix(0.55, 1.0, up), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        #endif
        float nl = dot(N, L), nv = max(dot(N, V), 0.02);
        float wrap = clamp((nl + 0.25) / 1.25, 0.0, 1.0);
        vec3 color = base * (1.0 - m) * shade * (ambient * (0.65 + 0.35 * N.y) + keyColor * RECIPROCAL_PI * wrap * 1.2 + rimColor * RECIPROCAL_PI * max(dot(N, rimDirection), 0.0) * 0.8);
        vec3 f0 = mix(vec3(0.04), base, m);
        vec3 F = f0 + (max(vec3(1.0 - r), f0) - f0) * pow(1.0 - nv, 5.0);
        vec3 H = normalize(L + V);
        float a2 = pow(max(r, 0.09), 4.0), nh = max(dot(N, H), 0.0), dd = nh * nh * (a2 - 1.0) + 1.0;
        float D = min(a2 / (3.14159 * dd * dd), 60.0);
        float spec = D * 0.25 / max(mix(nv, 1.0, 0.5), 0.1);
        #ifdef FELT
          float fuzz = pow(1.0 - nv, 3.0);
          color += (base * 1.6 + 0.02) * fuzz * (keyColor * 0.20 * smoothstep(-0.3, 0.6, nl) + rimColor * 0.75 * smoothstep(-0.5, 0.5, dot(N, rimDirection)));
          color += F * spec * keyColor * max(nl, 0.0) * 0.3;
        #else
          color += F * spec * keyColor * max(nl, 0.0) * shade;
          color += F * around(reflect(-V, N), r) * shade * mix(1.0, 2.3, m);
          float edge = pow(1.0 - nv, 3.0) * smoothstep(-0.4, 0.6, dot(N, rimDirection));
          color += rimColor * edge * mix(0.08, 0.35, m) * shade;
        #endif
        #ifdef HIDE
          // a film of moisture: small, sharp glints on top of the soft shine
          vec3 Nw = normalize(mix(N, normalize(vNormalW), 0.55));
          float wet = pow(max(dot(Nw, H), 0.0), 420.0) * 3.0 + pow(max(dot(Nw, H), 0.0), 60.0) * 0.18;
          color += keyColor * wet * 0.5 * shade * smoothstep(0.0, 0.2, nl);
          color += around(reflect(-V, Nw), 0.12) * (0.04 + 0.5 * pow(1.0 - nv, 4.0)) * shade;
        #endif
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ------------------------------------------------------------------ the eye

const EYE_RADIUS = 0.52;

function eyeMaterial(light: FurLight, side: number, glow: { value: number }, casement: { value: number }) {
  return new THREE.ShaderMaterial({
    name: "eye",
    uniforms: {
      ...lightUniforms(light),
      side: { value: side },
      gaze: { value: new THREE.Matrix3() },
      lids: { value: new THREE.Vector2() },
      pupil: { value: 0.2 },
      tapetum: { value: 0.25 },
      glow,
      casement,
    },
    vertexShader: /* glsl */ `
      varying vec3 vAt, vWorld;
      varying mat3 vFrame;
      void main() {
        vAt = position;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        mat3 m = mat3(modelMatrix);
        float s = 1.0 / length(m[0]);
        vFrame = m * s;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${lightGlsl}
      uniform float side, pupil, tapetum, glow, casement;
      uniform mat3 gaze;
      uniform vec2 lids;
      varying vec3 vAt, vWorld;
      varying mat3 vFrame;

      const float LIMBUS = 0.905;                       // radius of the iris, the eyeball being 1
      const float PLANE = 0.50;                        // how deep the iris lies

      float arch(vec2 p) {                             // signed distance to the window opening, p = (x, height)
        p -= vec2(0.0, 1.5);
        return p.y > 0.0 ? length(p) - 1.4 : max(abs(p.x) - 1.4, -p.y - 0.8);
      }
      float spot(vec3 R, vec3 from, vec3 at, float size) {
        vec3 d = normalize(at - from);
        float c = max(1.0 - dot(R, d), 0.0);
        return exp(-c / size);
      }
      // the guest's room as the eye sees it: a bright arched window in a black wall
      vec3 mirror(vec3 from, vec3 R) {
        vec3 color = vec3(0.0);
        if (R.z > 0.02) {
          float t = (-3.3 - from.z) / R.z;
          vec3 hit = from + R * t;
          float d = arch(hit.xy);
          float px = max(length(dFdx(hit.xy)), length(dFdy(hit.xy))) + 0.02;
          float open = smoothstep(px, -px, d + 0.05);
          float bars = min(abs(hit.x), min(abs(hit.y - 1.5), abs(hit.y - 2.25) + step(1.38, abs(hit.x)))) - 0.045;
          open *= mix(1.0, smoothstep(-px, px, bars), casement);
          // beyond it: warm walls, the glowing middle of the room, the darker floor
          vec3 far = hit + R * min((3.6 - hit.y) / max(R.y, 0.001), min(7.0 / R.z, 8.0));
          float high = smoothstep(-0.5, 3.4, from.y + R.y * 6.0);
          vec3 inside = mix(vec3(0.16, 0.055, 0.020), vec3(1.0, 0.66, 0.36), high) * (0.55 + 0.45 * smoothstep(1.6, 0.0, abs(hit.x)));
          vec3 lamps = vec3(1.0, 0.80, 0.55) * (spot(R, hit, vec3(0.0, 2.5, 0.4), 0.0045) * 30.0 + spot(R, hit, vec3(0.0, 2.5, 0.4), 0.05) * 2.2)
                     + vec3(1.0, 0.36, 0.10) * (spot(R, hit, vec3(3.4, 0.8, 0.1), 0.012) * 7.0);
          color += open * (inside * 0.85 + lamps) * glow;
        }
        return color;
      }

      // height of the lid edges above the axis of the eye, in degrees, exactly as cat.py builds them
      vec2 rims(float a) {
        float A = a < 0.0 ? 61.0 : 57.0;
        float k = min(abs(a) / A, 0.999);
        float mid = -13.0 * smoothstep(34.0, 66.0, -a);
        float shut = -17.0 * pow(1.0 - k * k, 0.9);
        float upper = 49.0 * pow(1.0 - pow(k, 2.2), 0.72) * (1.0 - 0.24 * smoothstep(8.0, -46.0, a));
        float lower = -42.0 * pow(1.0 - k * k, 0.66);
        return mid + vec2(mix(upper, shut, lids.x), mix(lower, shut, lids.y));
      }

      void main() {
        vec3 sock = normalize(vAt);
        float az = degrees(atan(sock.x * side, sock.z)), el = degrees(asin(clamp(sock.y, -1.0, 1.0)));
        vec2 rim = rims(az);
        float up = rim.x - el, low = el - rim.y;

        vec3 P = transpose(gaze) * sock;
        vec3 worldV = normalize(cameraPosition - vWorld);
        mat3 toEye = transpose(gaze) * transpose(vFrame);
        vec3 V = toEye * worldV;
        vec3 L = toEye * keyDirection;

        // the cornea: a smaller, steeper dome over the iris
        float rP = length(P.xy);
        vec3 dome = normalize(P - vec3(0.0, 0.0, 0.30));
        vec3 N = normalize(mix(dome, P, smoothstep(0.80, 0.95, rP)));

        // look through it
        vec3 I = refract(-V, N, 1.0 / 1.34);
        float t = (P.z - PLANE) / max(-I.z, 0.15);
        vec2 q = (P.xy + I.xy * max(t, 0.0)) / LIMBUS;
        float r = length(q);
        vec2 dir = q / max(r, 1e-4);

        // the pupil: round in the dark, a pointed slit in the light
        float open = smoothstep(0.0, 1.0, pupil);
        float tall = 0.76, wide = mix(0.040, 0.68, open);
        float yy = clamp(q.y / tall, -1.0, 1.0);
        float slit = wide * pow(max(1.0 - yy * yy, 0.0), mix(1.05, 0.5, smoothstep(0.1, 0.8, open)));
        float ruffle = (noise(vec3(dir * 9.0, 2.0)) - 0.5) * 0.016 + (noise(vec3(dir * 26.0, 5.0)) - 0.5) * 0.009;
        float dp = (abs(q.x) - slit + ruffle * smoothstep(0.0, 0.08, slit)) * inversesqrt(1.0 + pow(2.0 * wide * yy / tall, 2.0));
        dp = abs(q.y) > tall ? max(dp, length(vec2(q.x, abs(q.y) - tall))) : dp;
        float fw = fwidth(dp) + 0.004;
        float hole = smoothstep(fw, -fw, dp);

        // 0 at the pupil, 1 at the rim, along the fibre
        float rho = clamp(dp / max(dp + (1.0 - r), 0.02), 0.0, 1.0);

        // fibres: fine radial threads that wander, cross and thicken, in two depths
        vec2 warp = vec2(noise(vec3(dir * 3.0, rho * 2.4)), noise(vec3(dir * 3.0 + 9.0, rho * 2.4))) - 0.5;
        vec2 fine = vec2(noise(vec3(dir * 17.0, rho * 6.0)), noise(vec3(dir * 17.0 + 5.0, rho * 6.0))) - 0.5;
        vec2 d1 = normalize(dir + warp * 0.17 + fine * 0.035);
        vec2 d2 = normalize(dir - warp * 0.12 + fine * 0.050 + I.xy * 0.03);
        float f1 = noise(vec3(d1 * 30.0, rho * 2.2));
        float f2 = noise(vec3(d1 * 72.0, rho * 3.0 + 7.0));
        float f3 = noise(vec3(d2 * 16.0, rho * 1.7 + 3.0));
        float f4 = noise(vec3(d1 * 170.0, rho * 4.0 + 11.0));
        float f5 = noise(vec3(d2 * 105.0, rho * 3.5 + 19.0));
        float near2 = smoothstep(0.5, 0.12, fwidth(q.x) * 60.0);                      // the finest threads only show close up
        float thread = mix(f1 * 0.55 + f2 * 0.45, f1 * 0.30 + f2 * 0.28 + f5 * 0.20 + f4 * 0.22, near2);
        float strandy = smoothstep(0.30, 0.70, thread);
        float ridge = 1.0 - abs(2.0 * f2 - 1.0);
        float silver = pow(1.0 - abs(2.0 * f5 - 1.0), 5.0) * near2;                    // single bright threads on top
        float relief = noise(vec3(normalize(d1 + L.yx * vec2(-1.0, 1.0) * 0.016) * 72.0, rho * 3.0 + 7.0)) - f2;

        vec3 olive = vec3(0.045, 0.060, 0.004), green = vec3(0.115, 0.225, 0.007), gold = vec3(0.42, 0.185, 0.003), amber = vec3(0.30, 0.050, 0.0008);
        float zone = rho + (f3 - 0.5) * 0.36 + (f1 - 0.5) * 0.12;
        vec3 iris = mix(green, gold, smoothstep(0.08, 0.44, zone));
        iris = mix(iris, amber, smoothstep(0.48, 0.90, zone) * 0.90);
        iris = mix(iris, olive, smoothstep(0.86, 1.02, zone) * 0.7);
        iris *= 0.22 + 1.25 * strandy + 0.22 * ridge * ridge;
        iris += (iris * 1.6 + vec3(0.030, 0.026, 0.004)) * silver * smoothstep(0.04, 0.25, rho);
        iris *= 1.0 + relief * 1.5;
        // the wavy collar around the pupil, and the dark pits behind it
        float collar = rho - 0.17 - (f3 - 0.5) * 0.10 - (f1 - 0.5) * 0.05;
        iris *= 1.0 + 0.55 * exp(-collar * collar * 900.0) - 0.30 * smoothstep(0.0, 0.03, collar) * smoothstep(0.16, 0.03, collar);
        float pit = smoothstep(0.66, 0.80, noise(vec3(d2 * 13.0, rho * 2.6 + 31.0)));
        iris *= 1.0 - 0.62 * pit * smoothstep(0.12, 0.3, rho) * smoothstep(0.95, 0.6, rho);
        iris = mix(iris, iris * vec3(0.40, 0.24, 0.16), smoothstep(0.62, 0.80, noise(vec3(q * 7.0, 3.0))) * 0.5);       // freckles
        iris *= mix(0.20, 1.0, smoothstep(0.0, 0.050, dp));                                                             // dark seam around the pupil
        iris *= mix(1.0, 0.03, smoothstep(0.70, 0.97, r + (f1 - 0.5) * 0.06));                                           // limbal ring

        // light: falls through the cornea, gathers on the far side of the iris
        float day = clamp(dot(N, L) * 0.65 + 0.42, 0.0, 1.0);
        vec2 lit = normalize(L.xy + 1e-4);
        float caustic = pow(clamp(dot(dir, -lit) * 0.5 + 0.5, 0.0, 1.0), 2.5) * smoothstep(0.12, 0.62, r) * smoothstep(1.02, 0.72, r);
        vec3 color = iris * (ambient * 1.2 + keyColor * RECIPROCAL_PI * (day * 0.95 + caustic * 1.35));

        // tapetum: a mirror at the back of the eye
        float back = pow(clamp(V.z, 0.0, 1.0), 6.0);
        vec3 shine = mix(vec3(0.10, 0.62, 0.34), vec3(0.62, 0.72, 0.16), smoothstep(0.55, 0.0, r)) * (0.30 + 0.70 * smoothstep(0.75, 0.0, r)) * (0.8 + 0.4 * noise(vec3(q * 5.0, 8.0)));
        vec3 well = vec3(0.0035, 0.0030, 0.0030) + shine * back * tapetum * tapetum * keyColor * 0.34;
        color = mix(color, well, hole);

        // the white, hardly ever seen
        float white = smoothstep(0.985, 1.045, r);
        float vein = pow(1.0 - abs(2.0 * noise(vec3(sock * 13.0)) - 1.0), 9.0);
        vec3 sclera = mix(vec3(0.16, 0.100, 0.065), vec3(0.20, 0.035, 0.025), vein * 0.4) * (ambient + keyColor * RECIPROCAL_PI * clamp(dot(sock, toEye * keyDirection) * 0.6 + 0.4, 0.0, 1.0));
        sclera *= mix(0.12, 0.8, smoothstep(1.0, 1.35, r));
        color = mix(color, sclera, white);
        // the pink corner next to the nose
        float corner = smoothstep(-50.0, -59.0, az + (noise(sock * 21.0) - 0.5) * 4.0);
        color = mix(color, vec3(0.20, 0.052, 0.042) * (ambient + keyColor * 0.22 * day), corner);

        // shade of the lids
        float shade = mix(0.10, 1.0, smoothstep(-1.0, 27.0, up)) * mix(0.42, 1.0, smoothstep(-1.0, 11.0, low));
        color *= shade * smoothstep(58.5, 53.0, az);

        // everything the wet surface mirrors
        // (a flatter dome than the real one: large, calm highlights look wetter)
        vec3 Nm = normalize(P + vec3(0.0, 0.0, 0.42));
        vec3 Nw = vFrame * (gaze * Nm);
        float nv = max(dot(N, V), 0.0);
        float fresnel = 0.035 + 0.75 * pow(1.0 - nv, 5.0);
        // a breath of unevenness in the tear film
        vec3 film = vec3(noise(sock * 6.0), noise(sock * 6.0 + 5.0), noise(sock * 6.0 + 11.0)) - 0.5;
        vec3 R = reflect(-worldV, normalize(Nw + film * 0.022));
        float seen = smoothstep(0.5, 9.0, up);
        color += mirror(vWorld, R) * (0.17 + fresnel) * mix(0.10, 1.0, seen);
        // the tree behind him and the bulbs of the room, small and coloured
        vec3 rl = toEye * R;
        for (int i = 0; i < 6; i++) {
          float k = float(i);
          float a = 0.35 + k * 0.52 + 0.22 * sin(k * 5.1);
          vec3 d = normalize(vec3(cos(a) * (0.75 + 0.2 * sin(k * 3.7)), sin(a) * 0.62 + 0.12, 0.50 + 0.25 * fract(k * 0.618)));
          vec3 c = i % 3 == 0 ? vec3(1.0, 0.16, 0.08) : i % 3 == 1 ? vec3(1.0, 0.66, 0.22) : vec3(0.20, 0.9, 0.35);
          float s = sqrt(max(2.0 - 2.0 * dot(rl, d), 0.0)) / (0.030 + 0.030 * fract(k * 0.37 + 0.2));
          color += c * (smoothstep(1.0, 0.45, s) * (0.9 + 1.4 * smoothstep(0.7, 0.0, s)) + exp(-s * 1.3) * 0.10) * mix(0.10, 1.0, seen) * (length(rimColor) * 0.38);
        }
        // light from behind skims the wet edge
        color += rimColor * pow(1.0 - nv, 5.0) * 0.05 * seen;
        // the tears that stand on the lower lid
        float pool = smoothstep(2.3, 1.1, low) * smoothstep(-0.8, 0.7, low);
        float spark = 0.35 + 0.65 * smoothstep(0.35, 0.75, noise(vec3(az * 0.16, 1.0, 4.0)));
        color += keyColor * pool * spark * 0.085 * smoothstep(-58.0, -30.0, az) * smoothstep(56.0, 30.0, az) + color * pool * 0.5;

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ------------------------------------------------------------------ timing helpers

const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * t * (t * (6 * t - 15) + 10);
};
const bump = (a: number, b: number, c: number, x: number) => smooth(a, b, x) * (1 - smooth(b, c, x));

/** Monotone cubic through (time, value) keys: never overshoots, rests where two values are equal. */
function track(...keys: [number, number][]) {
  const n = keys.length;
  const d = keys.slice(1).map((k, i) => (k[1] - keys[i][1]) / (k[0] - keys[i][0]));
  const m = keys.map((_, i) => (i === 0 || i === n - 1 || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (t: number) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const s = (t - keys[i][0]) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * keys[i][1] + (s3 - 2 * s2 + s) * h * m[i] + (3 * s2 - 2 * s3) * keys[i + 1][1] + (s3 - s2) * h * m[i + 1];
  };
}

/** Cat blink: shuts quickly, opens slowly. */
const blink = (t: number, at: number, shut: number, hold: number, open: number) => smooth(at, at + shut, t) * (1 - smooth(at + shut + hold, at + shut + hold + open, t));

const wobble = (t: number, seed: number) => Math.sin(t * 1.13 + seed) * 0.5 + Math.sin(t * 2.17 + seed * 2.3) * 0.3 + Math.sin(t * 3.71 + seed * 4.1) * 0.2;

/** Eyes never rest: tiny jumps, a few times a second. */
function saccade(t: number, seed: number) {
  const k = Math.floor(t * 2.3 + seed);
  const f = clamp((t * 2.3 + seed - k) / 0.12, 0, 1);
  const r = (i: number) => {
    const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  return lerp(r(k - 1), r(k), f);
}

// ------------------------------------------------------------------ the porter

type Lid = { mesh: THREE.Mesh; upper: boolean };
type Eye = { socket: THREE.Group; material: THREE.ShaderMaterial; lids: Lid[]; side: number };

const GIFT_REST = new V3(0, 0, -1.35);
/** Where the window pane is. */
const GLASS = -3.27;

export class NightPorter {
  static readonly duration = 16.6;
  static readonly cue = { eye: 1.3, blink: 4.0, face: 5.0, meow: 6.75, windowOpens: 7.5, pawIn: 7.65, giftDown: 11.0, pawOut: 12.1, windowCloses: 13.1, leaves: 14.7 };

  readonly root = new THREE.Group();
  readonly gift = new THREE.Object3D();

  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly arm = new THREE.Group();
  private readonly motion: Motion = { time: { value: 0 }, fold: { value: 0 }, wall: { value: 100 } };
  private readonly glow = { value: 1 };
  private readonly casement = { value: 1 };
  private readonly eyes: Eye[] = [];
  private readonly ears: { node: THREE.Object3D; side: number }[] = [];
  private readonly jaw = new THREE.Group();
  private readonly teeth: THREE.Object3D;
  private readonly bones = new Map<string, { bone: THREE.Object3D; rest: THREE.Quaternion; frame: THREE.Quaternion }>();
  private readonly light: FurLight;
  private readonly indoors: FurLight;
  private readonly room: FurLight;

  constructor(gltf: { scene: THREE.Group }, room: FurLight) {
    this.root.name = "night-porter";
    // his own copy of the key light, so that setGlow() can dim it
    const light: FurLight = { ...room, keyColor: { value: room.keyColor.value.clone() } };
    this.light = light;
    this.indoors = { ...light, keyColor: { value: new THREE.Color() }, rimColor: { value: new THREE.Color() } };
    this.room = room;
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const find = (name: string) => {
      const o = scene.getObjectByName(name);
      if (!o) throw new Error(`cat.glb has no ${name}`);
      return o;
    };
    const fur = (name: string, length: number, density: number, curl: number, thickness = 1, lit = light) => {
      const mesh = find(name) as THREE.Mesh;
      growFur(mesh, { shells: 22, length, density, curl, thickness, light: lit });
      return mesh;
    };

    const finishes: Record<string, () => THREE.Material> = {
      cat_felt: () => finish(light, { color: "#b3161c", map: texture("map"), normalMap: texture("normalMap"), rough: 0.9, kind: "FELT" }, this.motion),
      cat_braid: () => finish(light, { color: "#f0b850", rough: 0.42, metal: 0.85, kind: "BRAID" }, this.motion),
      cat_brass: () => finish(light, { color: "#e8b257", rough: 0.24, metal: 1 }, this.motion),
      cat_plate: () => finish(light, { color: "#f5cf8e", map: texture("map"), rough: 0.26, metal: 1, kind: "ENGRAVED" }, this.motion),
      cat_leather: () => finish(light, { color: "#6d0c10", rough: 0.40, kind: "LEATHER" }, this.motion),
      cat_nose: () => finish(light, { rough: 0.40, kind: "HIDE" }, this.motion),
      cat_whisker: () => finish(light, { color: "#fff4e2", rough: 0.4, kind: "HAIR" }, this.motion),
      cat_tooth: () => finish(light, { color: "#f3e6cd", rough: 0.18 }, this.motion),
      cat_tongue: () => finish(light, { color: "#b8484c", rough: 0.32, kind: "TONGUE" }, this.motion),
    };
    const made = new Map<string, THREE.Material>();
    let current: THREE.MeshStandardMaterial;
    const texture = (slot: "map" | "normalMap") => {
      const t = current[slot];
      if (t) t.anisotropy = 8;
      return t;
    };
    const dress = (name: string) => {
      const node = find(name);
      node.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        current = o.material as THREE.MeshStandardMaterial;
        if (!made.has(current.name)) made.set(current.name, finishes[current.name]());
        o.material = made.get(current.name)!;
        if (!o.geometry.attributes.uv) o.geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count * 2), 2));
      });
      return node;
    };

    this.head.add(fur("cat_head", 0.42, 96, 0.6), dress("cat_nose"), dress("cat_whiskers"), dress("cat_hat"), (this.teeth = dress("cat_teeth")));
    for (const [suffix, side] of [["L", 1], ["R", -1]] as const) {
      const ear = fur("cat_ear_" + suffix, 0.46, 96, 0.4);
      this.ears.push({ node: ear, side });
      this.head.add(ear);
      const at = find("M_eye_" + suffix);
      const socket = new THREE.Group();
      socket.position.copy(at.position);
      socket.quaternion.copy(at.quaternion);
      const material = eyeMaterial(light, side, this.glow, this.casement);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(EYE_RADIUS, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateX(Math.PI / 2), material);
      ball.name = "cat_eye_" + suffix;
      socket.add(ball);
      const lids = (["upper", "lower"] as const).map((k) => ({ mesh: fur(`cat_lid_${k}_${suffix}`, 0.15, 96, 0.2), upper: k === "upper" }));
      this.head.add(socket, ...lids.map((l) => l.mesh));
      this.eyes.push({ socket, material, lids, side });
    }
    const jaw = fur("cat_jaw", 0.40, 96, 0.5);
    this.jaw.position.copy(jaw.position);
    jaw.position.set(0, 0, 0);
    const tongue = dress("cat_tongue");
    tongue.position.sub(this.jaw.position);
    this.jaw.add(jaw, tongue);
    this.head.add(this.jaw);

    this.chest.add(fur("cat_chest", 0.72, 74, 1, 1.05), dress("cat_collar"));
    this.body.add(this.chest, this.head);

    const rig = find("cat_paw_rig");
    for (const name of ["arm", "wrist", "toe0", "toe1", "toe2", "toe3"]) {
      const bone = find(name);
      const frame = new THREE.Quaternion();
      for (let p = bone.parent; p && p !== rig; p = p.parent) frame.premultiply(p.quaternion);
      this.bones.set(name, { bone, rest: bone.quaternion.clone(), frame });
    }
    // inside the room the glow of the tree hardly reaches him
    fur("cat_paw", 0.23, 90, 0.5, 1, this.indoors);
    this.arm.add(rig);
    this.arm.rotation.order = "YXZ";
    this.head.rotation.order = "YXZ";

    this.gift.name = "gift";
    this.root.add(this.body, this.arm, this.gift);
    this.perform(0, new V3(0, 1.65, 1.2));
  }

  /** How bright the room behind the guest is (1 = all lamps on, 0 = dark). Scales the key light and the mirror image in his eyes. */
  setGlow(warm: number) {
    this.glow.value = warm;
  }

  /** Turns a bone by angles (degrees) about the axes of the resting arm: x = across, y = up, z = forward. */
  private bend(name: string, x: number, y = 0, z = 0) {
    const b = this.bones.get(name)!;
    turn.setFromEuler(euler.set(rad(x), rad(y), rad(z), "YXZ"));
    b.bone.quaternion.copy(b.frame).invert().multiply(turn).multiply(b.frame).multiply(b.rest);
  }

  private setLid(lid: Lid, shut: number) {
    const w = lid.mesh.morphTargetInfluences!;
    const c = clamp(shut, 0, 1);
    w[0] = c < 0.5 ? c * 2 : 2 - c * 2;
    w[1] = c < 0.5 ? 0 : c * 2 - 1;
  }

  /** Sets the whole pose for `t` seconds after he arrives. `guest` is what his eyes follow (the camera). */
  perform(t: number, guest: THREE.Vector3) {
    this.motion.time.value = t;
    this.light.keyColor.value.copy(this.room.keyColor.value).multiplyScalar(lerp(0.12, 1, this.glow.value));
    const night = this.room.rimColor.value;
    this.indoors.rimColor.value.setRGB(0.80, 0.85, 0.95).multiplyScalar(0.62 * (0.3 * night.r + 0.6 * night.g + 0.1 * night.b));   // a cool edge, or the black sleeve is lost against the black face
    this.indoors.keyColor.value.copy(this.light.keyColor.value).multiplyScalar(1.22);
    this.root.visible = t < NightPorter.duration;
    const breath = Math.sin(t * 1.9);
    const near = 1 - smooth(5.0, 6.35, t);                      // 1 while his eye is at the window
    const cue = NightPorter.cue;
    this.motion.fold.value = near;

    // ---- where he is
    const scale = Math.exp(lerp(0, Math.log(PEEP), near));
    const yaw = PEEP_YAW * near + headYaw(t) + wobble(t, 1) * 0.6;
    const pitch = headPitch(t) + wobble(t, 4) * 0.5 + breath * 0.35 - 3 * bump(7.9, 8.3, 9.0, t);
    const roll = headRoll(t) + wobble(t, 9) * 0.5;
    this.head.rotation.set(rad(pitch), rad(yaw), rad(roll));
    this.body.scale.setScalar(scale);
    faceAt.set(bodyX(t), bodyY(t) + breath * 0.018, bodyZ(t));
    // the eye stays put at the window while the head breathes around it
    eyeAt.copy(this.eyes[0].socket.position).applyEuler(this.head.rotation).multiplyScalar(scale);
    peepAt.set(slideIn(t), 1.72 + breath * 0.022, -5.62).sub(eyeAt);
    this.body.position.lerpVectors(faceAt, peepAt, near);
    // the neck follows the head a little
    this.chest.rotation.set(rad(pitch * 0.15), rad(yaw * 0.45), rad(roll * 0.25));
    this.chest.scale.set(1 + breath * 0.006, 1, 1 + breath * 0.010);
    this.body.updateMatrixWorld(true);

    // ---- eyes
    this.casement.value = 1 - smooth(cue.windowOpens, cue.windowOpens + 0.8, t) + smooth(cue.windowCloses, cue.windowCloses + 0.8, t);
    this.motion.wall.value = this.casement.value > 0.6 ? GLASS : 100; // his whiskers do not go through a shut window
    const slow = blink(t, cue.blink, 0.34, 0.16, 0.62);
    const content = blink(t, 13.55, 0.42, 0.30, 0.75);
    const quick = Math.max(blink(t, 2.92, 0.07, 0.02, 0.17), blink(t, 7.42, 0.07, 0.02, 0.18), blink(t, 9.72, 0.08, 0.03, 0.2), blink(t, 12.35, 0.07, 0.02, 0.18), blink(t, 14.9, 0.08, 0.05, 0.25));
    const shut = Math.max(1 - smooth(cue.eye, cue.eye + 0.85, t), slow, content, quick);
    const follow = track2(t);
    const dx = saccade(t, 0.3) * 0.7;
    const dy = saccade(t, 5.7) * 0.5;
    for (const eye of this.eyes) {
      eye.socket.updateWorldMatrix(true, false);
      look.copy(guest).applyMatrix4(inverse.copy(eye.socket.matrixWorld).invert());
      const gx = clamp(THREE.MathUtils.radToDeg(Math.atan2(look.x, look.z)), -24, 24);
      const gy = clamp(THREE.MathUtils.radToDeg(Math.atan2(look.y, Math.hypot(look.x, look.z))), -17, 17);
      const ex = lerp(lookX(t), gx, follow) + dx;
      const ey = lerp(lookY(t), gy, follow) + dy;
      const u = eye.material.uniforms;
      (u.gaze.value as THREE.Matrix3).setFromMatrix4(m4.makeRotationFromEuler(euler.set(rad(-ey), rad(ex), 0, "YXZ")));
      // the upper lid rides on the eyeball: looking down lowers it
      const up = clamp(lidUpper(t) - ey * 0.006, 0, 1);
      const down = lidLower(t);
      const closeUp = lerp(up, 1, shut);
      const closeLow = lerp(down, 1, shut * 0.98);
      for (const lid of eye.lids) this.setLid(lid, lid.upper ? closeUp : closeLow);
      (u.lids.value as THREE.Vector2).set(closeUp, closeLow);
      u.pupil.value = pupil(t) + 0.012 * Math.sin(t * 5.3) + 0.01 * wobble(t * 2, 3);
      u.tapetum.value = tapetum(t);
    }

    // ---- ears, jaw
    for (const { node, side } of this.ears) {
      const flick = side > 0 ? twitch(t, 2.35) + twitch(t, 7.62) * 0.8 + twitch(t, 12.6) : twitch(t, 3.62) + twitch(t, 9.1) + twitch(t, 13.35) * 0.8;
      const listen = earTurn(t) * (side > 0 ? 1 : 0.7);
      node.rotation.set(rad(-5 * flick + 3 * wobble(t, side) + earBack(t) * -9), rad(side * (listen + flick * 16)), rad(side * (-6 * flick - earBack(t) * 9)));
    }
    this.teeth.visible = meow(t) > 0.12;
    this.jaw.rotation.x = rad(meow(t) * 13 + breath * 0.25);

    // ---- the white glove
    const grip = 1 - smooth(cue.giftDown + 0.02, cue.giftDown + 0.38, t);
    giftAt.set(giftX(t), giftY(t), giftZ(t));
    this.gift.position.copy(t < cue.giftDown ? giftAt : GIFT_REST);
    const settle = t < cue.giftDown;
    const sway = settle ? Math.sin(t * 3.1) * 2.2 * (1 - smooth(9.9, 10.7, t)) : 0;
    const nudge = 1 - smooth(11.78, 12.02, t);
    this.gift.rotation.set(rad(sway * 0.8), rad(settle ? lerp(-4, 9, smooth(8.2, 10.6, t)) : 9 * nudge), rad(sway));
    wrist.set(giftX(t) + wristX(t), giftY(t) + wristY(t), giftZ(t) + wristZ(t));
    const down = armPitch(t);
    const across = armYaw(t);
    this.arm.rotation.set(rad(down), rad(across), rad(armRoll(t)));
    reach.set(0, 0, FOREARM).applyEuler(this.arm.rotation);
    this.arm.position.copy(wrist).sub(reach);
    this.arm.visible = t > 7.55 && t < 13.7;
    const poke = bump(11.45, 11.8, 12.2, t);
    this.bend("wrist", handPitch(t) - down, -across * 0.7 + 4 * poke, 0);
    const open = bump(11.0, 11.3, 11.75, t);
    for (let i = 0; i < 4; i++) {
      const outer = Math.abs(i - 1.5) - 0.5;
      const carry = 34 + outer * 6;
      const free = 14 + 6 * wobble(t * 1.4, i);
      let curl = lerp(free, carry, grip) - open * 24;
      curl += poke * (i === 2 ? -4 : 34);
      this.bend("toe" + i, curl, (i - 1.5) * (open * 7 - grip * 2));
    }
  }
}

const PEEP = 3.05;
const PEEP_YAW = -27;
const FOREARM = 2.92;

const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const m4 = new THREE.Matrix4();
const inverse = new THREE.Matrix4();
const look = new V3();
const faceAt = new V3();
const peepAt = new V3();
const eyeAt = new V3();
const giftAt = new V3();
const wrist = new V3();
const reach = new V3();

const twitch = (t: number, at: number) => bump(at, at + 0.07, at + 0.2, t) + 0.7 * bump(at + 0.2, at + 0.27, at + 0.5, t);

// ------------------------------------------------------------------ the performance, as (second, value) keys

const slideIn = track([-0.4, -7.0], [0, -5.2], [0.5, -2.7], [1.2, 0.0], [5.2, 0.0]);

const bodyX = track([5, 0], [6.4, 0.0], [7.7, 0.05], [8.8, 0.62], [12.4, 0.62], [13.3, 0.1], [14.7, 0.08], [15.5, 1.6], [16.6, 7.5]);
const bodyY = track([5, 1.75], [6.4, 1.86], [7.9, 1.86], [9.2, 2.25], [12.2, 2.25], [13.3, 1.86], [14.7, 1.86], [15.4, 2.0], [16.6, 1.5]);
const bodyZ = track([5, -6.2], [6.4, -8.15], [7.8, -8.1], [9.2, -6.35], [11.75, -6.4], [12.85, -7.95], [14.7, -7.95], [15.6, -8.6], [16.6, -10]);
const headYaw = track([5.2, 0], [6.4, 3], [7.6, -4], [8.6, -10], [12.2, -9], [13.3, 0], [14.6, 0], [15.6, 62], [16.4, 88]);
const headPitch = track([0, 6], [1.5, 8], [5.0, 8], [5.6, -2], [6.5, 1], [7.6, 1], [9.0, 13], [11.4, 17], [12.2, 9], [13.2, 0], [13.95, 0], [14.2, 12], [14.55, -2], [15.4, 4]);
const headRoll = track([0, 4], [1.4, 0], [6.35, 0], [6.8, 12], [7.5, 11], [8.5, 5], [10.6, 8], [12.4, -3], [13.2, 0], [15, 0], [16, -6]);

const lookX = track([1.2, 0], [2.35, 0], [2.52, -15], [2.95, -14], [3.12, 13], [3.42, 12], [3.6, 0]);
const lookY = track([1.2, 6], [2.3, 4], [2.52, -5], [2.95, -4], [3.12, 5], [3.42, 5], [3.6, 0]);
// how much his eyes are on the guest; in between they are on the gift
const track2 = track([3.42, 0], [3.58, 1], [8.3, 1], [8.5, 0.35], [9.5, 0.35], [9.62, 1], [10.0, 1], [10.15, 0.1], [12.05, 0.1], [12.25, 1], [15.0, 1], [15.3, 0.2]);
const lidUpper = track([1.2, 0.2], [2.2, 0.03], [3.4, 0.16], [5.5, 0.24], [6.6, 0.14], [7.4, 0.33], [9, 0.28], [13.4, 0.30], [14.6, 0.38], [16, 0.3]);
const lidLower = track([1.2, 0.1], [2.2, 0.0], [3.6, 0.08], [6.6, 0.04], [7.5, 0.12], [13.4, 0.12], [14.6, 0.34], [16, 0.3]);
const pupil = track([1.2, 0.96], [2.0, 0.94], [2.9, 0.2], [3.5, 0.13], [3.9, 0.22], [5.2, 0.2], [6.3, 0.38], [6.8, 0.5], [7.6, 0.32], [9.0, 0.3], [12.4, 0.34], [13.3, 0.42], [16, 0.4]);
const tapetum = track([1.2, 0.9], [2.0, 0.8], [2.9, 0.05], [5, 0.02], [6.5, 0.03], [13, 0.03], [15.2, 0.3], [16.2, 0.8]);
const meow = track([6.62, 0], [6.8, 0.55], [6.95, 1], [7.12, 0.7], [7.4, 0]);
const earTurn = track([1, 0], [2.4, 10], [5.0, 4], [6.6, -6], [7.4, 4], [8.8, 12], [12.3, 6], [13.4, -4], [15.2, 20]);
const earBack = track([4, 0], [4.4, 0.5], [5, 0], [13.5, 0], [14, 0.6], [15, 0]);

// the gift: bottom centre of the box
const giftX = track([7.5, -0.45], [8.6, -0.3], [9.6, -0.05], [10.6, 0], [11, 0], [12.1, 0], [12.7, -0.25], [13.3, -0.5]);
const giftY = track([7.5, -1.6], [8.3, 1.05], [9.35, 0.98], [9.75, 0.86], [10.55, 0.07], [11, 0], [12.05, 0], [12.5, 0.55], [12.78, 0.5], [13.3, -1.7]);
const giftZ = track([7.5, -5.5], [8.3, -5.0], [9.75, -1.62], [10.5, -1.38], [11, -1.35], [12.05, -1.35], [12.85, -3.9], [13.3, -4.6]);
// the wrist, seen from there
const wristX = track([11.0, 0], [11.4, 0.06], [11.8, 0.16], [12.05, 0.14], [12.5, 0]);
const wristY = track([10.9, 0.99], [11.05, 0.99], [11.42, 1.25], [11.78, 1.07], [12.02, 1.06], [12.3, 1.3], [12.9, 1.1]);
const wristZ = track([10.95, -0.72], [11.42, -0.80], [11.78, -0.98], [12.02, -0.92], [12.4, -1.0], [12.9, -0.9]);
const armPitch = track([7.5, -20], [8.3, 2], [9.5, 7], [9.95, 13], [10.5, 28], [12.0, 28], [12.45, 14], [12.8, -14], [13.2, -40]);
const armYaw = track([7.5, 0], [8.6, 8], [10.6, 12], [12.1, 12], [13.0, 4]);
const armRoll = track([8, 0], [9.6, -5], [10.8, 0], [11.4, 0], [11.8, 6], [12.2, 0]);
const handPitch = track([7.5, 0], [8.3, 4], [9.5, 6], [10.6, 2], [11.05, 2], [11.42, -10], [11.78, 12], [12.02, 14], [12.4, 6], [13, 10]);
