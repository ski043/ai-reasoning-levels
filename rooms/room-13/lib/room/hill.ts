/**
 * The neighbour. From Room 13 it looks like a hill with coral on it.
 *
 * Local space has the centre of its near eye at the origin, +x toward the snout
 * and +z out of the eye. The skin and what grows on it come from Blender; the
 * eyeball and the lids are made here so that they can move.
 */
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clamp01, damp, lerp, random, smooth, type Uniforms } from "./shared";
import { NOISE_GLSL, WATER_GLSL, waterUniforms } from "./water";

export type HillData = {
  eyeRadius: number;
  flora: number[][];
  floraNames: string[];
  photophores: number[][];
};

// ---------------------------------------------------------------------------
// Skin
// ---------------------------------------------------------------------------

/** `awake` is given for the body, which has a sleeping shape and a waking one; the lids do not. */
function skinMaterial(uniforms: Uniforms, awake?: THREE.IUniform<number>) {
  return new THREE.ShaderMaterial({
    defines: awake ? { MORPH: 1 } : {},
    uniforms: awake ? { ...waterUniforms(uniforms), uAwake: awake } : waterUniforms(uniforms),
    vertexShader: /* glsl */ `
      attribute vec4 color;
      attribute vec3 aRest;
      #ifdef MORPH
        attribute vec3 aAwake;
        attribute vec3 aAwakeNormal;
        uniform float uAwake;
      #else
        attribute float aFold;
      #endif
      varying vec3 vRest;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vOcclusion;
      varying float vFold;
      varying vec3 vLocal;
      void main() {
        vRest = aRest;
        #ifdef MORPH
          vec3 shape = mix( position, aAwake, uAwake );
          vec3 facing = mix( normal, aAwakeNormal, uAwake );
          vFold = 0.0;
        #else
          vec3 shape = position;
          vec3 facing = normal;
          vFold = aFold;
        #endif
        vLocal = shape;
        vec4 world = modelMatrix * vec4( shape, 1.0 );
        vWorld = world.xyz;
        vNormal = normalize( mat3( modelMatrix ) * facing );
        vOcclusion = color.r;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      ${WATER_GLSL}
      uniform float uBio;
      uniform float uWave;
      #ifdef MORPH
        uniform float uAwake;
      #else
        const float uAwake = 1.0;
      #endif
      varying vec3 vRest;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vOcclusion;
      varying float vFold;
      varying vec3 vLocal;

      void main() {
        float lid = step( 0.0005, vFold );
        vec3 p = vRest;
        float broad = fbm3( p * 0.46 );
        float mottle = fbm3( p * 1.7 + 7.0 );
        float fine = noise3( p * 9.0 );
        vec3 skin = mix( vec3( 0.028, 0.045, 0.055 ), vec3( 0.135, 0.150, 0.135 ), smoothstep( 0.32, 0.68, broad ) );
        skin = mix( skin, vec3( 0.19, 0.135, 0.092 ), smoothstep( 0.54, 0.74, mottle ) * 0.7 );

        vec3 n = normalize( vNormal );
        vec3 bumpA = vec3( noise3( p * 2.9 ), noise3( p * 2.9 + 17.0 ), noise3( p * 2.9 + 31.0 ) ) - 0.5;
        vec3 bumpB = vec3( noise3( p * 11.0 ), noise3( p * 11.0 + 5.0 ), noise3( p * 11.0 + 9.0 ) ) - 0.5;
        n = normalize( n + bumpA * 0.75 + bumpB * 0.45 );

        float weed = smoothstep( 0.25, 0.85, n.y ) * smoothstep( 0.38, 0.66, fbm3( p * 1.1 + 3.0 ) );
        skin = mix( skin, vec3( 0.035, 0.125, 0.062 ), weed );
        float barnacle = smoothstep( 0.74, 0.84, noise3( p * 4.4 ) ) * smoothstep( 0.46, 0.7, fbm3( p * 0.8 + 11.0 ) );
        skin = mix( skin, vec3( 0.40, 0.36, 0.29 ), barnacle );
        skin *= 0.7 + 0.6 * fine;

        float ao = mix( 0.16, 1.0, vOcclusion * vOcclusion );
        vec3 ambient = mix( vec3( 0.006, 0.018, 0.028 ), vec3( 0.038, 0.135, 0.19 ), n.y * 0.5 + 0.5 );
        vec3 colour = skin * ( ambient * ao * 2.2 + floodLight( vWorld, n ) * ao * 2.9 + eyeLight( vWorld, n ) * ( 0.4 + 0.6 * ao ) );

        float rim = pow( 1.0 - max( dot( n, normalize( cameraPosition - vWorld ) ), 0.0 ), 3.0 );
        colour += vec3( 0.006, 0.045, 0.072 ) * rim * ao;

        // veins of light under the skin, which only show when she stirs
        float vein = 1.0 - smoothstep( 0.0, 0.022, abs( fbm3( p * 0.85 + vec3( 2.0, 5.0, 1.0 ) ) - 0.5 ) );
        float swept = smoothstep( 0.0, 0.2, uWave - clamp( ( p.x + 26.0 ) / 34.0, 0.0, 1.0 ) );
        float alive = max( uBio - 0.3, 0.0 ) * 0.14 + swept * ( 0.16 + 0.07 * sin( uTime * 3.0 + p.x * 1.3 ) );
        colour += vec3( 0.04, 0.55, 0.50 ) * vein * alive * ao * ( 1.0 - 0.6 * lid );

        // lids only (vFold runs from the margin outwards): a few broken creases close to the margin
        float crease = smoothstep( 0.72, 1.0, sin( vFold * 23.0 + fbm3( p * 2.6 ) * 7.0 ) );
        colour *= 1.0 - 0.34 * crease * smoothstep( 0.03, 0.1, vFold ) * ( 1.0 - smoothstep( 0.22, 0.48, vFold ) );

        // a lash line along the margin, shadow where the lid tucks under, and the same dark rim where
        // the skin meets the eyeball, so that the eye is outlined right round, corners and all
        colour *= 1.0 - lid * max( 0.68 * smoothstep( 0.07, 0.012, vFold ), 0.34 * smoothstep( 0.45, 0.9, vFold ) );
        float shell = length( vec3( vLocal.xy, vLocal.z / 0.8 ) );
        colour *= 1.0 - ( 1.0 - lid ) * 0.8 * uAwake * smoothstep( 2.25, 1.55, shell );

        // the groove the lids tuck into and the old folds outside it, which give the eye its socket
        float around = length( vec2( p.x / 1.4, ( p.y - 0.1 ) / 1.16 ) ) + ( noise3( p * 1.9 ) - 0.5 ) * 0.2;
        float groove = smoothstep( 0.26, 0.0, abs( around - 0.99 ) );
        float folds = smoothstep( 0.11, 0.0, abs( around - 1.46 ) ) + 0.75 * smoothstep( 0.1, 0.0, abs( around - 1.82 ) );
        folds *= smoothstep( 0.3, 0.6, noise3( p * 0.9 + 4.0 ) );
        colour *= 1.0 - uAwake * smoothstep( -0.8, 0.0, p.z ) * min( 0.72, 0.64 * groove + 0.55 * folds );

        // and the whole hide is wet: it catches the light of the eye
        vec3 toEye = normalize( uEyePos - vWorld );
        float gloss = pow( max( dot( reflect( -toEye, n ), normalize( cameraPosition - vWorld ) ), 0.0 ), 14.0 );
        colour += uEyeColor * uEyeLight * gloss * 0.09 * ao;

        gl_FragColor = vec4( throughWater( colour, vWorld ), 1.0 );
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// What grows on it
// ---------------------------------------------------------------------------

const FLORA_LOOK: Record<string, [number[], number[], number[]]> = {
  // base colour, tip colour, glow colour
  flora_branch: [[0.3, 0.045, 0.04], [0.85, 0.3, 0.18], [1.0, 0.42, 0.3]],
  flora_fan: [[0.19, 0.035, 0.17], [0.6, 0.16, 0.46], [0.9, 0.35, 0.95]],
  flora_sponge: [[0.3, 0.19, 0.03], [0.75, 0.56, 0.12], [1.0, 0.78, 0.22]],
  flora_anemone: [[0.06, 0.17, 0.16], [0.5, 0.8, 0.62], [0.3, 1.0, 0.75]],
  flora_brain: [[0.1, 0.15, 0.075], [0.34, 0.42, 0.2], [0.45, 0.9, 0.5]],
  flora_barnacle: [[0.17, 0.155, 0.13], [0.55, 0.52, 0.43], [0.45, 0.65, 1.0]],
  flora_kelp: [[0.028, 0.07, 0.02], [0.15, 0.26, 0.055], [0.55, 0.9, 0.25]],
  flora_worms: [[0.26, 0.23, 0.2], [0.85, 0.16, 0.08], [1.0, 0.32, 0.26]],
};

function floraMaterial(uniforms: Uniforms, name: string) {
  const [base, tip, glow] = FLORA_LOOK[name] ?? FLORA_LOOK.flora_barnacle;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...waterUniforms(uniforms),
      uBase: { value: new THREE.Color(...(base as [number, number, number])) },
      uTip: { value: new THREE.Color(...(tip as [number, number, number])) },
      uGlow: { value: new THREE.Color(...(glow as [number, number, number])) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 color;
      uniform float uTime;
      uniform float uSway;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vPaint;
      void main() {
        mat4 place = modelMatrix * instanceMatrix;
        vec4 world = place * vec4( position, 1.0 );
        float beat = uTime * 0.85 + world.x * 0.9 + world.z * 1.3;
        world.xz += vec2( sin( beat ), cos( beat * 0.8 + world.x * 0.4 ) ) * color.r * 0.13 * uSway;
        vWorld = world.xyz;
        vNormal = normalize( mat3( place ) * normal );
        vPaint = color.rgb;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${WATER_GLSL}
      uniform float uBio;
      uniform float uWave;
      uniform vec3 uBase;
      uniform vec3 uTip;
      uniform vec3 uGlow;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vPaint;
      void main() {
        vec3 n = normalize( vNormal );
        if ( !gl_FrontFacing ) n = -n;
        vec3 albedo = mix( uBase, uTip, vPaint.b );
        vec3 ambient = mix( vec3( 0.01, 0.028, 0.042 ), vec3( 0.06, 0.19, 0.26 ), n.y * 0.5 + 0.5 );
        vec3 colour = albedo * ( ambient * 1.5 + floodLight( vWorld, n ) * 2.6 + eyeLight( vWorld, n ) );
        float pulse = 0.72 + 0.28 * sin( uTime * 1.8 + vWorld.x * 2.7 + vWorld.z * 1.9 );
        float stir = smoothstep( 0.0, 0.3, uWave - 0.4 );
        colour += uGlow * vPaint.g * pulse * ( uBio * uBio * 0.42 + stir * 0.35 );
        gl_FragColor = vec4( throughWater( colour, vWorld ), 1.0 );
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Photophores: rows of small lanterns along the flank
// ---------------------------------------------------------------------------

function photophores(data: number[][], uniforms: Uniforms, awake: THREE.IUniform<number>) {
  const position = new Float32Array(data.length * 3);
  const raised = new Float32Array(data.length * 3);
  const info = new Float32Array(data.length * 3);
  data.forEach(([x, y, z, nx, ny, nz, size, along, row], i) => {
    position.set([x + nx * 0.06, y + ny * 0.06, z + nz * 0.06], i * 3);
    raised.set([x + nx * 0.06, y + ny * 0.06, orbit(x, y, z) + nz * 0.06], i * 3);
    // the ring around the eye lights last
    info.set([size, row === 4 ? 1.08 + (i % 7) * 0.015 : along, row], i * 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aInfo", new THREE.BufferAttribute(info, 3));
  geometry.setAttribute("aAwake", new THREE.BufferAttribute(raised, 3));
  geometry.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...waterUniforms(uniforms), uScale: { value: 1000 }, uAwake: awake },
    vertexShader: /* glsl */ `
      attribute vec3 aInfo;
      attribute vec3 aAwake;
      uniform float uAwake;
      uniform float uTime;
      uniform float uBio;
      uniform float uWave;
      uniform float uScale;
      varying vec3 vColour;
      void main() {
        vec4 world = modelMatrix * vec4( mix( position, aAwake, uAwake ), 1.0 );
        vec4 view = viewMatrix * world;
        float lit = smoothstep( -0.04, 0.03, uWave - aInfo.y );
        float shimmer = 0.75 + 0.25 * sin( uTime * 4.5 - aInfo.y * 34.0 + aInfo.z * 1.7 );
        float sleepy = max( uBio - 0.25, 0.0 ) * 0.5 * pow( 0.5 + 0.5 * sin( uTime * 0.6 + aInfo.y * 40.0 + aInfo.z * 2.0 ), 3.0 );
        vec3 hue = aInfo.z > 3.5 ? vec3( 1.0, 0.68, 0.2 ) : mix( vec3( 0.1, 0.9, 1.0 ), vec3( 0.45, 1.0, 0.6 ), aInfo.z / 3.0 );
        float dist = length( world.xyz - cameraPosition );
        vColour = hue * ( lit * shimmer * 2.4 + sleepy + 0.05 ) * exp( -max( dist - 4.0, 0.0 ) * 0.035 );
        gl_PointSize = aInfo.x * ( 3.0 + lit * 3.4 ) * uScale / -view.z;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColour;
      void main() {
        float d = length( gl_PointCoord - 0.5 ) * 2.0;
        float core = smoothstep( 0.34, 0.12, d );
        float halo = pow( max( 1.0 - d, 0.0 ), 2.6 ) * 0.5;
        gl_FragColor = vec4( vColour * ( core + halo ), 1.0 );
      }
    `,
  });
  const points = new THREE.Points(geometry, material);
  return { points, material };
}

// ---------------------------------------------------------------------------
// The eye
// ---------------------------------------------------------------------------

function eyeMaterial(uniforms: Uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...waterUniforms(uniforms),
      uGaze: { value: new THREE.Vector3(0, 0, 1) },
      uCamera: { value: new THREE.Vector3() },
      uPupil: { value: 0.22 },
      uShine: { value: 0 },
      uWindow: { value: new THREE.Vector3() },
      uWindowNormal: { value: new THREE.Vector3(0, 0, 1) },
      uWindowRight: { value: new THREE.Vector3(1, 0, 0) },
      uWindowUp: { value: new THREE.Vector3(0, 1, 0) },
      uViewer: { value: new THREE.Vector2() },
      uRoomLight: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vLocal = position;
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        vNormal = normalize( mat3( modelMatrix ) * normal );
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      ${WATER_GLSL}
      uniform vec3 uGaze;
      uniform vec3 uCamera;
      uniform float uPupil;
      uniform float uShine;
      uniform vec3 uWindow;
      uniform vec3 uWindowNormal;
      uniform vec3 uWindowRight;
      uniform vec3 uWindowUp;
      uniform vec2 uViewer;
      uniform float uRoomLight;
      varying vec3 vLocal;
      varying vec3 vWorld;
      varying vec3 vNormal;

      void main() {
        vec3 n = normalize( vLocal );
        vec3 gaze = normalize( uGaze );
        vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), gaze ) );
        vec3 up = cross( gaze, right );
        float facing = dot( n, gaze );
        float theta = acos( clamp( facing, -1.0, 1.0 ) );
        vec2 q = vec2( dot( n, right ), dot( n, up ) );
        vec2 dir = q / max( length( q ), 1e-4 );
        const float IRIS = 0.62;
        float pupil = length( q / vec2( sin( uPupil * 1.3 ), sin( uPupil * 0.8 ) ) );
        float r = theta / IRIS;

        // sclera: deep and dull, with veins
        float vein = smoothstep( 0.045, 0.0, abs( noise3( n * 9.0 + 3.0 ) - 0.5 ) ) * smoothstep( IRIS, IRIS + 0.4, theta );
        vec3 sclera = mix( vec3( 0.03, 0.045, 0.06 ), vec3( 0.14, 0.085, 0.05 ), noise3( n * 6.0 ) );
        sclera += vec3( 0.08, 0.016, 0.008 ) * vein;

        // iris: gold fibres running out from the pupil
        float fibre = noise3( vec3( dir * 13.0, r * 3.0 ) ) * 0.55 + noise3( vec3( dir * 41.0, r * 7.0 ) ) * 0.45;
        vec3 honey = vec3( 1.0, 0.74, 0.20 );
        vec3 iris = mix( honey, vec3( 0.95, 0.42, 0.03 ), smoothstep( 0.22, 0.55, r ) );
        iris = mix( iris, vec3( 0.36, 0.09, 0.004 ), smoothstep( 0.55, 0.95, r ) );
        iris *= 0.22 + 1.45 * smoothstep( 0.28, 0.76, fibre );
        iris += honey * 0.5 * smoothstep( 0.22, 0.0, abs( pupil - 1.45 + ( fibre - 0.5 ) * 0.9 ) );
        iris += vec3( 0.95, 0.55, 0.1 ) * smoothstep( 0.8, 0.9, noise3( n * 27.0 ) ) * 0.55;
        iris *= 1.0 - 0.82 * smoothstep( 0.84, 1.0, r );
        float inIris = smoothstep( IRIS + 0.014, IRIS - 0.014, theta );
        float inPupil = smoothstep( 1.05, 0.95, pupil ) * step( 0.0, facing );
        vec3 albedo = mix( sclera, iris, inIris );
        albedo = mix( albedo, vec3( 0.001 ), inPupil );

        vec3 worldNormal = normalize( vNormal );
        vec3 light = vec3( 0.03, 0.075, 0.1 ) + floodLight( vWorld, worldNormal ) * 1.3;
        vec3 colour = albedo * ( light + uShine * 1.25 * inIris * ( 1.0 - inPupil ) );
        colour += honey * uShine * 0.34 * smoothstep( 2.3, 1.0, pupil ) * ( 1.0 - inPupil ) * step( 0.0, facing );
        // the iris lights the white next to it, so that the eye stays a ball, not a hole, when she looks aside
        float beside = exp( -max( theta - IRIS, 0.0 ) * 2.4 ) * ( 0.65 + 0.7 * noise3( n * 7.0 ) );
        colour += uShine * ( 1.0 - inIris ) * ( vec3( 0.17, 0.075, 0.022 ) * beside + vec3( 0.012, 0.018, 0.022 ) + vec3( 0.05, 0.01, 0.004 ) * vein );

        // the wet cornea mirrors the great window, and whoever stands in it
        vec3 view = normalize( vLocal - uCamera );
        vec3 mirrored = reflect( view, n );
        float toward = dot( mirrored, uWindowNormal );
        if ( toward > 0.001 ) {
          float t = dot( uWindow - vLocal, uWindowNormal ) / toward;
          if ( t > 0.0 ) {
            vec3 hit = vLocal + mirrored * t - uWindow;
            vec2 w = vec2( dot( hit, uWindowRight ), dot( hit, uWindowUp ) ) / 1.68;
            float d = length( w );
            float glass = smoothstep( 1.04, 0.96, d );
            vec3 room = mix( vec3( 1.0, 0.52, 0.2 ), vec3( 0.32, 0.13, 0.055 ), smoothstep( -0.3, 0.9, w.y ) );
            vec2 s = w - uViewer;
            float head = smoothstep( 0.19, 0.16, length( s - vec2( 0.0, 0.02 ) ) );
            float shoulders = smoothstep( 0.36, 0.32, length( vec2( s.x, ( s.y + 0.52 ) * 1.25 ) ) );
            room *= 1.0 - max( head, shoulders ) * 0.96;
            float ring = smoothstep( 0.06, 0.0, abs( d - 1.0 ) );
            colour += ( room * glass * 0.42 + vec3( 0.9, 0.62, 0.24 ) * ring * 0.35 ) * uRoomLight;
          }
        }
        colour += vec3( 0.65, 0.88, 1.0 ) * pow( max( dot( mirrored, normalize( vec3( -0.4, 0.52, 0.75 ) ) ), 0.0 ), 260.0 ) * 1.6;
        colour += vec3( 0.3, 0.6, 0.8 ) * pow( max( dot( mirrored, normalize( vec3( 0.55, 0.3, 0.78 ) ) ), 0.0 ), 900.0 );

        gl_FragColor = vec4( throughWater( colour, vWorld ), 1.0 );
      }
    `,
  });
}

/** The eye and its socket are pressed this much flatter, so that it sits in the face. */
const FLAT = 0.8;

/** How far the skin lies from the middle of the eye in any direction in front. */
function skinRadius(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  const near: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const deep = z / FLAT;
    const r = Math.hypot(x, y, deep);
    if (z > -0.3 && r < 4.6) near.push(x / r, y / r, deep / r, r);
  }
  const STEP = Math.PI / 18;
  const columns = 19;
  const rows = 17;
  const table = new Float32Array(columns * rows);
  const limit = Math.cos(STEP * 0.95);
  for (let j = 0; j < rows; j++) {
    const elevation = (j - 8) * STEP;
    for (let i = 0; i < columns; i++) {
      const azimuth = (i - 9) * STEP;
      const dx = Math.sin(azimuth) * Math.cos(elevation);
      const dy = Math.sin(elevation);
      const dz = Math.cos(azimuth) * Math.cos(elevation);
      let sum = 0;
      let weight = 0;
      for (let k = 0; k < near.length; k += 4) {
        const dot = near[k] * dx + near[k + 1] * dy + near[k + 2] * dz;
        if (dot > limit) {
          const w = (dot - limit) * (dot - limit);
          sum += near[k + 3] * w;
          weight += w;
        }
      }
      table[j * columns + i] = weight ? sum / weight : 2.5;
    }
  }
  return (azimuth: number, elevation: number) => {
    const x = Math.min(columns - 1.001, Math.max(0, azimuth / STEP + 9));
    const y = Math.min(rows - 1.001, Math.max(0, elevation / STEP + 8));
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const at = (a: number, b: number) => table[b * columns + a];
    return lerp(lerp(at(i, j), at(i + 1, j), fx), lerp(at(i, j + 1), at(i + 1, j + 1), fx), fy);
  };
}

/**
 * A ridge of hide around the eye, heaviest over the brow, so that the lids sit in an orbit
 * and do not bulge like a bubble. Returns the new depth of a point near the eye. It only
 * rises as she wakes: a sleeping hill should not have eyebrows.
 */
function orbit(x: number, y: number, z: number) {
  if (z < -0.6) return z;
  const rho = Math.hypot(x / 1.4, (y - 0.1) / 1.16);
  const ridge = smooth(0.84, 1.05, rho) * (1 - smooth(1.15, 1.95, rho));
  if (ridge <= 0) return z;
  const brow = smooth(0.15, 0.95, (y - 0.1) / (1.16 * rho));
  return z + ridge * Math.min(0.85, Math.max(0, 1.16 + 0.36 * brow - z));
}

/** The skin rises to meet the eye, so that it sits in a socket and not on a stalk. */
function raiseSocket(geometry: THREE.BufferGeometry) {
  const SOCKET = 1.38; // just under the eyeball
  const rest = geometry.getAttribute("position");
  const position = new THREE.BufferAttribute(new Float32Array(rest.count * 3), 3);
  for (let i = 0; i < rest.count; i++) {
    const x = rest.getX(i);
    const y = rest.getY(i);
    const z = rest.getZ(i) / FLAT;
    const r = Math.hypot(x, y, z);
    let scale = 1;
    if (z > 0 && r > 0.01 && r < SOCKET) {
      const distance = Math.hypot(Math.atan2(x, z) / 1.3, (Math.asin(y / r) - 0.05) / 0.95);
      scale = lerp(r, SOCKET, 1 - smooth(0.85, 1.45, distance)) / r;
    }
    position.setXYZ(i, x * scale, y * scale, z * scale * FLAT);
  }
  geometry.setAttribute("position", position);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

/** Gives the skin its waking shape as a second set of positions, and returns that shape. */
function addAwakeShape(geometry: THREE.BufferGeometry) {
  const position = (geometry.getAttribute("position") as THREE.BufferAttribute).clone();
  for (let i = 0; i < position.count; i++) position.setZ(i, orbit(position.getX(i), position.getY(i), position.getZ(i)));
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", position);
  shape.setIndex(geometry.getIndex());
  shape.computeVertexNormals();
  geometry.setAttribute("aAwake", position);
  geometry.setAttribute("aAwakeNormal", shape.getAttribute("normal"));
  return shape;
}

const AZ_MAX = 1.42;
const CORNER = 1.08;
const COLUMNS = 80;
const ROWS = 17; // an inner edge, a lip and fifteen rows of lid

function lid(side: 1 | -1, skin: (a: number, e: number) => number, material: THREE.Material) {
  const count = (COLUMNS + 1) * ROWS;
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const rest = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const colour = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
  const fold = new THREE.BufferAttribute(new Float32Array(count), 1);
  const index: number[] = [];
  for (let j = 0; j < ROWS - 1; j++) {
    for (let i = 0; i < COLUMNS; i++) {
      const a = j * (COLUMNS + 1) + i;
      const b = a + 1;
      const c = b + COLUMNS + 1;
      const d = a + COLUMNS + 1;
      if (side > 0) index.push(a, b, c, a, c, d);
      else index.push(a, c, b, a, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("aRest", rest);
  geometry.setAttribute("color", colour);
  geometry.setAttribute("aFold", fold);
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.2);

  function write(openness: number, target: THREE.BufferAttribute) {
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i <= COLUMNS; i++) {
        const azimuth = (i / COLUMNS) * 2 * AZ_MAX - AZ_MAX;
        const k = azimuth / CORNER;
        const closed = -0.12 * Math.cos((azimuth / AZ_MAX) * Math.PI * 0.5);
        const open = (side > 0 ? 0.6 : -0.46) * Math.pow(Math.max(0, 1 - k * k), side > 0 ? 0.6 : 0.75);
        const margin = lerp(closed, open, openness);
        const q = azimuth / AZ_MAX;
        const outer = side * (side > 0 ? 1.12 : 1.02) * (1 - 0.34 * q * q * q * q);
        let elevation: number;
        let radius: number;
        let t = 0;
        if (j === 0) {
          elevation = margin + side * 0.045;
          radius = 1.515;
        } else if (j === 1) {
          elevation = margin - side * 0.014;
          radius = 1.57;
        } else {
          t = Math.pow((j - 2) / (ROWS - 3), 1.15);
          elevation = lerp(margin, outer, t);
          radius = 1.6 + 0.028 * Math.sin(t * 19 + azimuth * 1.7) * smooth(0.1, 0.3, t) * (1 - smooth(0.55, 0.8, t)) + 0.03 * Math.exp(-((t / 0.07) ** 2));
        }
        // beyond the eyeball the lid sinks into the surrounding skin
        const beyond = Math.max(Math.abs(azimuth) - 1.14, elevation - 0.76, -0.62 - elevation, 0);
        const sink = smooth(0, 0.34, beyond);
        radius = lerp(radius, Math.min(radius, skin(azimuth, elevation) - 0.09), sink);
        if (j === ROWS - 1) radius = Math.min(radius, Math.max(0.3, skin(azimuth, elevation) - 0.12));
        const c = Math.cos(elevation);
        const n = j * (COLUMNS + 1) + i;
        target.setXYZ(n, Math.sin(azimuth) * c * radius, Math.sin(elevation) * radius, Math.cos(azimuth) * c * radius * FLAT);
        const shade = j === 0 ? 0.2 : j === 1 ? 0.55 : lerp(0.96, 0.8, t);
        colour.setXYZW(n, shade, shade, shade, 1);
        fold.setX(n, Math.max(0.001, t)); // above nought everywhere, which tells the shader it is a lid
      }
    }
  }

  write(0, rest);
  let current = -1;
  const mesh = new THREE.Mesh(geometry, material);
  return {
    mesh,
    set(openness: number) {
      if (Math.abs(openness - current) < 0.0005) return;
      current = openness;
      write(openness, position);
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    },
  };
}

// ---------------------------------------------------------------------------

const SLEEP = new THREE.Vector3(2.0, -0.9, -20.8);
const RISE = new THREE.Vector3(2.2, 3.9, -12.0);
const WAKE = new THREE.Vector3(0.28, 2.14, -6.3);
const GAZE_LIMIT = 0.5;

export type HillState = {
  /** 0 asleep where it has always been, 1 at the window. */
  rise: number;
  openness: number;
  /** Where it looks, in world space. */
  lookAt: THREE.Vector3;
  pupil: number;
  shine: number;
  camera: THREE.PerspectiveCamera;
  pixelHeight: number;
};

export function createHill(gltf: GLTF, data: HillData, uniforms: Uniforms) {
  const group = new THREE.Group();
  group.position.copy(SLEEP);
  const geometryOf = (name: string) => (gltf.scene.getObjectByName(name) as THREE.Mesh).geometry;

  const awake = { value: 0 };
  const skin = skinMaterial(uniforms);
  const bodySkin = skinMaterial(uniforms, awake);
  const bodyGeometry = geometryOf("body");
  bodyGeometry.setAttribute("aRest", bodyGeometry.getAttribute("position"));
  raiseSocket(bodyGeometry);
  const awakeShape = addAwakeShape(bodyGeometry);
  group.add(new THREE.Mesh(bodyGeometry, bodySkin));

  // growth on the back
  const flora = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.ShaderMaterial }>();
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();
  data.floraNames.forEach((name, kind) => {
    const geometry = geometryOf(name);
    const material = floraMaterial(uniforms, name);
    flora.set(name, { geometry, material });
    const places = data.flora.filter((f) => f[0] === kind);
    const mesh = new THREE.InstancedMesh(geometry, material, places.length);
    places.forEach(([, x, y, z, nx, ny, nz, scale, yaw], i) => {
      normal.set(nx, ny, nz).normalize().lerp(up, 0.3).normalize();
      dummy.position.set(x - nx * 0.06, y - ny * 0.06, z - nz * 0.06);
      dummy.quaternion.setFromUnitVectors(up, normal);
      dummy.rotateY(yaw);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
  });

  const lanterns = photophores(data.photophores, uniforms, awake);
  group.add(lanterns.points);

  // the eyeball is only ever seen between the lids, so it is just a front cap
  const eye = eyeMaterial(uniforms);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(data.eyeRadius, 96, 72, Math.PI / 2 - 1.12, 2.24, Math.PI / 2 - 0.7, 1.26), eye);
  ball.scale.z = FLAT;
  group.add(ball);
  const around = skinRadius(awakeShape);
  const upper = lid(1, around, skin);
  const lower = lid(-1, around, skin);
  group.add(upper.mesh, lower.mesh);
  upper.set(0);
  lower.set(0);

  const rand = random(99);
  const gaze = new THREE.Vector3(0, 0, 1);
  const wanted = new THREE.Vector3();
  const saccade = new THREE.Vector2();
  let nextSaccade = 0;
  const local = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  const rotation = new THREE.Matrix3();
  const eyeWorld = new THREE.Vector3().copy(SLEEP);

  return {
    group,
    flora,
    rocks: [0, 1, 2].map((i) => geometryOf(`rock_${i}`)),
    eyeWorld,
    update(dt: number, time: number, state: HillState) {
      const t = clamp01(state.rise);
      group.position
        .copy(SLEEP)
        .multiplyScalar((1 - t) * (1 - t))
        .addScaledVector(RISE, 2 * (1 - t) * t)
        .addScaledVector(WAKE, t * t);
      const breath = Math.sin(time * 0.45);
      group.position.y += breath * 0.05 * (1 - t * 0.5);
      group.scale.setScalar(1 + breath * 0.004);
      group.rotation.set(Math.sin(t * Math.PI) * 0.035, lerp(-0.13, 0.015, smooth(0.1, 0.9, t)), lerp(0, 0.01, t) + Math.sin(t * Math.PI) * 0.06);
      group.updateMatrixWorld(true);
      eyeWorld.copy(group.position);
      uniforms.uEyePos.value.copy(group.position).z += 2.1;

      awake.value = smooth(0.15, 0.6, t);
      upper.set(state.openness);
      lower.set(state.openness);
      ball.visible = state.openness > 0.002;

      // where she looks, limited to what an eye can turn
      inverse.copy(group.matrixWorld).invert();
      wanted.copy(state.lookAt).applyMatrix4(inverse).normalize();
      if (time > nextSaccade) {
        nextSaccade = time + 0.6 + rand() * 1.9;
        saccade.set((rand() - 0.5) * 0.07, (rand() - 0.5) * 0.05);
      }
      wanted.x += saccade.x;
      wanted.y += saccade.y;
      wanted.normalize();
      if (wanted.z < Math.cos(GAZE_LIMIT)) {
        const side = Math.hypot(wanted.x, wanted.y) || 1;
        const scale = Math.sin(GAZE_LIMIT) / side;
        wanted.set(wanted.x * scale, wanted.y * scale, Math.cos(GAZE_LIMIT));
      }
      gaze.x = damp(gaze.x, wanted.x, 11, dt);
      gaze.y = damp(gaze.y, wanted.y, 11, dt);
      gaze.z = damp(gaze.z, wanted.z, 11, dt);
      gaze.normalize();

      const u = eye.uniforms;
      u.uGaze.value.copy(gaze);
      u.uPupil.value = state.pupil;
      u.uShine.value = state.shine;
      u.uCamera.value.copy(state.camera.position).applyMatrix4(inverse);
      u.uCamera.value.z /= FLAT;
      u.uWindow.value.set(0, 2.25, -4.12).applyMatrix4(inverse);
      rotation.setFromMatrix4(inverse);
      u.uWindowNormal.value.set(0, 0, 1).applyMatrix3(rotation).normalize();
      u.uWindowRight.value.set(1, 0, 0).applyMatrix3(rotation).normalize();
      u.uWindowUp.value.set(0, 1, 0).applyMatrix3(rotation).normalize();
      local.copy(state.camera.position);
      u.uViewer.value.set(local.x * 0.09, (local.y - 2.25) * 0.16 - 0.02);
      u.uRoomLight.value = 0.12 + uniforms.uLamps.value;

      lanterns.material.uniforms.uScale.value = state.pixelHeight * 0.5 * state.camera.projectionMatrix.elements[5];
    },
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
      });
      skin.dispose();
      bodySkin.dispose();
      eye.dispose();
      lanterns.material.dispose();
      for (const f of flora.values()) f.material.dispose();
    },
  };
}

export type Hill = ReturnType<typeof createHill>;
