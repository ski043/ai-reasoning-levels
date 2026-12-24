/** The bottom of the ocean, as seen through the window and the skylight. */
import * as THREE from "three";
import type { Hill } from "./hill";
import { clamp01, lerp, random, smooth, type Uniforms } from "./shared";
import { NOISE_GLSL, WATER_GLSL, waterUniforms } from "./water";

// ---------------------------------------------------------------------------
// Open water
// ---------------------------------------------------------------------------

function backdrop(uniforms: Uniforms) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const material = new THREE.ShaderMaterial({
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    uniforms: waterUniforms(uniforms),
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 far = inverse( projectionMatrix * viewMatrix ) * vec4( position.xy, 1.0, 1.0 );
        vDir = far.xyz / far.w - cameraPosition;
        gl_Position = vec4( position.xy, 1.0, 1.0 );
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      ${WATER_GLSL}
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize( vDir );
        vec3 colour = waterColour( dir );
        float around = atan( dir.x, -dir.z );
        // faint shafts from very far above
        if ( dir.y > 0.0 ) {
          float shaft = noise3( vec3( around * 8.0 + sin( uTime * 0.05 ) * 2.0, uTime * 0.05, 0.0 ) ) * noise3( vec3( around * 21.0, uTime * 0.09, 3.0 ) );
          colour += vec3( 0.012, 0.075, 0.095 ) * shaft * smoothstep( 0.02, 0.55, dir.y );
          colour += vec3( 0.004, 0.02, 0.03 ) * smoothstep( 0.75, 1.0, dir.y ) * ( 0.6 + 0.4 * noise3( vec3( dir.xz * 14.0, uTime * 0.3 ) ) );
        }
        // the drop-off and the ridges beyond it
        float ridge = -0.015 + 0.10 * noise3( vec3( around * 3.1, 1.0, 0.0 ) ) + 0.028 * noise3( vec3( around * 12.0, 5.0, 0.0 ) );
        colour = mix( colour, vec3( 0.0008, 0.0072, 0.0140 ), smoothstep( ridge + 0.003, ridge - 0.003, dir.y ) * 0.8 );
        // gold haze while she is looking
        vec3 toEye = normalize( uEyePos - cameraPosition );
        colour += uEyeColor * uEyeLight * 0.055 * pow( max( dot( dir, toEye ), 0.0 ), 14.0 );
        gl_FragColor = vec4( colour, 1.0 );
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

// ---------------------------------------------------------------------------
// The floor of the sea
// ---------------------------------------------------------------------------

const lattice = random(5);
const table = Array.from({ length: 4096 }, () => lattice());
function valueNoise(x: number, z: number) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const at = (a: number, b: number) => table[((a & 63) << 6) | (b & 63)];
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(at(i, j), at(i + 1, j), sx), lerp(at(i, j + 1), at(i + 1, j + 1), sx), sz);
}

export function seabedHeight(x: number, z: number) {
  const slope = lerp(-3.35, -1.7, smooth(-6, -15, z));
  const dunes = (valueNoise(x * 0.16 + 9, z * 0.16) - 0.5) * 1.3 + (valueNoise(x * 0.55, z * 0.55 + 3) - 0.5) * 0.34;
  const mound = 0.9 * Math.exp(-(((x + 5) / 10) ** 2 + ((z + 21) / 6) ** 2));
  return slope + dunes * smooth(-4.4, -8, z) + mound;
}

function groundMaterial(uniforms: Uniforms, rock: boolean) {
  return new THREE.ShaderMaterial({
    defines: rock ? { ROCK: "" } : {},
    uniforms: waterUniforms(uniforms),
    vertexShader: /* glsl */ `
      #ifdef ROCK
        attribute vec4 color;
      #endif
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vOpen;
      void main() {
        #ifdef USE_INSTANCING
          mat4 place = modelMatrix * instanceMatrix;
        #else
          mat4 place = modelMatrix;
        #endif
        vec4 world = place * vec4( position, 1.0 );
        vWorld = world.xyz;
        vNormal = normalize( mat3( place ) * normal );
        #ifdef ROCK
          vOpen = 0.25 + 0.75 * color.b;
        #else
          vOpen = 1.0;
        #endif
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      ${WATER_GLSL}
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vOpen;
      void main() {
        vec3 n = normalize( vNormal );
        float grain = fbm3( vWorld * 2.3 );
        #ifdef ROCK
          vec3 albedo = mix( vec3( 0.03, 0.045, 0.05 ), vec3( 0.14, 0.13, 0.11 ), grain );
          albedo = mix( albedo, vec3( 0.03, 0.11, 0.06 ), smoothstep( 0.4, 0.9, n.y ) * noise3( vWorld * 1.6 ) );
          n = normalize( n + ( vec3( noise3( vWorld * 7.0 ), noise3( vWorld * 7.0 + 4.0 ), noise3( vWorld * 7.0 + 8.0 ) ) - 0.5 ) * 0.8 );
        #else
          vec3 albedo = mix( vec3( 0.10, 0.095, 0.075 ), vec3( 0.25, 0.21, 0.15 ), grain );
          float ripple = cos( vWorld.x * 2.6 + vWorld.z * 7.5 + noise3( vWorld * 0.55 ) * 9.0 );
          n = normalize( n + vec3( 0.12, 0.0, 0.36 ) * ripple );
          albedo *= 0.72 + 0.56 * noise3( vWorld * 19.0 );
        #endif
        vec3 ambient = vec3( 0.022, 0.082, 0.115 ) * ( n.y * 0.4 + 0.6 );
        vec3 colour = albedo * ( ambient * vOpen + floodLight( vWorld, n ) * 2.1 * vOpen + eyeLight( vWorld, n ) );
        gl_FragColor = vec4( throughWater( colour, vWorld ), 1.0 );
      }
    `,
  });
}

function seabed(uniforms: Uniforms) {
  const geometry = new THREE.PlaneGeometry(110, 58, 240, 150);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, -33.2);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) position.setY(i, seabedHeight(position.getX(i), position.getZ(i)));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, groundMaterial(uniforms, false));
}

/** Scatters instances over the sand, keeping clear of where the neighbour comes up. */
function scatter(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, rand: () => number, size: [number, number], spread: number) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const dummy = new THREE.Object3D();
  let placed = 0;
  while (placed < count) {
    const x = (rand() - 0.5) * spread;
    const z = -4.9 - Math.pow(rand(), 1.3) * 26;
    if (Math.abs(x) < 3.4 && z > -11) continue;
    const s = lerp(size[0], size[1], rand() * rand());
    dummy.position.set(x, seabedHeight(x, z) - 0.04, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed++, dummy.matrix);
  }
  mesh.computeBoundingSphere();
  return mesh;
}

// ---------------------------------------------------------------------------
// Marine snow
// ---------------------------------------------------------------------------

function snow(uniforms: Uniforms, count: number, min: [number, number, number], size: [number, number, number], seed: number, stir: { value: number }, scale: { value: number }) {
  const rand = random(seed);
  const position = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    position.set([min[0] + rand() * size[0], min[1] + rand() * size[1], min[2] + rand() * size[2]], i * 3);
    seeds[i] = rand();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  geometry.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2),
    Math.hypot(...size) / 2 + 1,
  );
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...waterUniforms(uniforms), uStir: stir, uScale: scale, uFloor: { value: min[1] }, uHeight: { value: size[1] } },
    vertexShader: /* glsl */ `
      ${WATER_GLSL}
      attribute float aSeed;
      uniform float uStir;
      uniform float uScale;
      uniform float uFloor;
      uniform float uHeight;
      varying vec3 vColour;
      void main() {
        vec3 p = position;
        p.y = uFloor + mod( p.y - uFloor - uTime * ( 0.045 + 0.08 * fract( aSeed * 7.3 ) ), uHeight );
        p.x += sin( uTime * 0.23 + aSeed * 43.0 ) * 0.28;
        p.z += cos( uTime * 0.19 + aSeed * 31.0 ) * 0.2;
        vec3 away = p - uEyePos;
        p += normalize( away + 0.001 ) * uStir * 2.2 * exp( -length( away ) * 0.2 ) * ( 0.6 + 0.4 * sin( uTime * 3.0 + aSeed * 20.0 ) );
        vec4 view = viewMatrix * vec4( p, 1.0 );
        vec3 lit = floodLight( p, normalize( vec3( 0.0, 0.6, 0.8 ) ) ) * 0.55 + eyeLight( p, normalize( uEyePos - p ) ) * 0.8 + vec3( 0.045, 0.11, 0.15 );
        float dist = length( p - cameraPosition );
        vColour = lit * ( 0.25 + 0.75 * fract( aSeed * 13.7 ) ) * exp( -max( dist - 4.0, 0.0 ) * 0.055 );
        gl_PointSize = max( 1.2, ( 0.011 + 0.028 * pow( fract( aSeed * 3.1 ), 5.0 ) ) * uScale / -view.z );
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColour;
      void main() {
        float d = length( gl_PointCoord - 0.5 ) * 2.0;
        gl_FragColor = vec4( vColour * smoothstep( 1.0, 0.1, d ), 1.0 );
      }
    `,
  });
  return new THREE.Points(geometry, material);
}

// ---------------------------------------------------------------------------
// Fish
// ---------------------------------------------------------------------------

function fishGeometry() {
  // nose toward +x: cross-sections of (x, half height, half width)
  const sections = [
    [0.5, 0.005, 0.003],
    [0.33, 0.085, 0.04],
    [0.08, 0.12, 0.055],
    [-0.18, 0.08, 0.032],
    [-0.36, 0.022, 0.01],
  ];
  const sides = 8;
  const vertices: number[] = [];
  const index: number[] = [];
  for (const [x, h, w] of sections) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      vertices.push(x, Math.sin(a) * h, Math.cos(a) * w);
    }
  }
  for (let s = 0; s < sections.length - 1; s++) {
    for (let i = 0; i < sides; i++) {
      const a = s * sides + i;
      const b = s * sides + ((i + 1) % sides);
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const tail = vertices.length / 3;
  vertices.push(-0.34, 0, 0, -0.56, 0.13, 0, -0.48, 0, 0, -0.56, -0.13, 0);
  index.push(tail, tail + 1, tail + 2, tail, tail + 2, tail + 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function fishMaterial(uniforms: Uniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: waterUniforms(uniforms),
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      void main() {
        mat4 place = modelMatrix * instanceMatrix;
        vec3 p = position;
        float phase = float( gl_InstanceID ) * 1.7;
        p.z += sin( uTime * 9.0 + phase - p.x * 7.0 ) * 0.07 * smoothstep( 0.2, -0.55, p.x );
        vLocal = position;
        vec4 world = place * vec4( p, 1.0 );
        vWorld = world.xyz;
        vNormal = normalize( mat3( place ) * normal );
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${WATER_GLSL}
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      void main() {
        vec3 n = normalize( vNormal );
        if ( !gl_FrontFacing ) n = -n;
        vec3 albedo = mix( vec3( 0.55, 0.66, 0.7 ), vec3( 0.04, 0.11, 0.17 ), smoothstep( -0.02, 0.08, vLocal.y ) );
        float eye = smoothstep( 0.03, 0.02, length( vLocal.xy - vec2( 0.36, 0.02 ) ) );
        albedo *= 1.0 - eye;
        vec3 colour = albedo * ( vec3( 0.03, 0.09, 0.13 ) * ( n.y * 0.4 + 0.8 ) + floodLight( vWorld, n ) * 1.5 + eyeLight( vWorld, n ) );
        float glint = pow( max( dot( reflect( normalize( vWorld - cameraPosition ), n ), normalize( vec3( 0.0, 0.8, 0.5 ) ) ), 0.0 ), 18.0 );
        colour += vec3( 0.2, 0.55, 0.7 ) * glint * 0.3;
        gl_FragColor = vec4( throughWater( colour, vWorld ), 1.0 );
      }
    `,
  });
}

type School = { centre: [number, number, number]; range: [number, number, number]; speed: number; count: number; size: number };

const SCHOOLS: School[] = [
  { centre: [4.5, 4.2, -11.5], range: [5.5, 0.9, 3.2], speed: 0.11, count: 56, size: 0.55 },
  { centre: [-7, 5.8, -17], range: [6, 1.4, 4], speed: 0.075, count: 70, size: 0.6 },
  { centre: [-3, 8.4, 0.6], range: [2.6, 0.8, 2.6], speed: 0.16, count: 26, size: 0.42 },
];

function shoals(uniforms: Uniforms) {
  const geometry = fishGeometry();
  const material = fishMaterial(uniforms);
  const rand = random(17);
  const total = SCHOOLS.reduce((sum, s) => sum + s.count, 0);
  const mesh = new THREE.InstancedMesh(geometry, material, total);
  mesh.frustumCulled = false;
  const fish = SCHOOLS.flatMap((school, index) =>
    Array.from({ length: school.count }, () => ({
      school,
      index,
      offset: new THREE.Vector3((rand() - 0.5) * 3.2, (rand() - 0.5) * 1.2, (rand() - 0.5) * 2.2),
      phase: rand() * 6.28,
      size: school.size * (0.7 + rand() * 0.6),
      lag: rand() * 1.4,
    })),
  );
  const dummy = new THREE.Object3D();
  const next = new THREE.Vector3();
  const away = new THREE.Vector3();
  const along = new THREE.Vector3(1, 0, 0);
  const heading = new THREE.Vector3();

  function place(f: (typeof fish)[number], t: number, out: THREE.Vector3) {
    const { centre, range, speed } = f.school;
    const a = (t - f.lag) * speed * Math.PI + f.index * 2.1;
    return out.set(
      centre[0] + Math.sin(a) * range[0] + f.offset.x + Math.sin(t * 0.7 + f.phase) * 0.22,
      centre[1] + Math.sin(a * 2.3) * range[1] + f.offset.y + Math.sin(t * 1.1 + f.phase * 2) * 0.14,
      centre[2] + Math.cos(a) * range[2] + f.offset.z,
    );
  }

  return {
    mesh,
    update(time: number, flee: number) {
      fish.forEach((f, i) => {
        place(f, time, dummy.position);
        place(f, time + 0.12, next);
        heading.subVectors(next, dummy.position).normalize();
        if (flee > 0.001 && f.index < 2) {
          away.subVectors(dummy.position, uniforms.uEyePos.value).normalize();
          away.y += 0.35;
          dummy.position.addScaledVector(away, flee * (7 + f.lag * 4));
          heading.lerp(away.normalize(), clamp01(flee * 2)).normalize();
        }
        dummy.quaternion.setFromUnitVectors(along, heading);
        dummy.scale.setScalar(f.size);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Jellyfish
// ---------------------------------------------------------------------------

function jellyGeometry() {
  const bell = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.53).toNonIndexed();
  const positions: number[] = Array.from(bell.getAttribute("position").array);
  const normals: number[] = Array.from(bell.getAttribute("normal").array);
  const part: number[] = new Array(positions.length / 3).fill(0);
  const rand = random(3);
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2;
    const length = 1.6 + rand() * 1.8;
    const radius = 0.88;
    const segments = 12;
    for (let s = 0; s < segments; s++) {
      const point = (t: number, side: number) => {
        const r = radius * (1 - t * 0.35);
        const w = 0.035 * (1 - t) * side;
        return [Math.cos(a) * r - Math.sin(a) * w, -0.08 - t * length, Math.sin(a) * r + Math.cos(a) * w];
      };
      const quad = [point(s / segments, -1), point(s / segments, 1), point((s + 1) / segments, 1), point((s + 1) / segments, -1)];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        positions.push(...quad[i]);
        normals.push(Math.cos(a), 0, Math.sin(a));
        part.push((s + (i > 1 ? 1 : 0)) / segments + 0.001);
      }
    }
  }
  bell.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("aAlong", new THREE.Float32BufferAttribute(part, 1));
  return geometry;
}

const JELLIES: [number, number, number, number, number][] = [
  // x, y, z, size, hue
  [-4.6, 3.4, -9.5, 0.5, 0],
  [4.4, 5.4, -13, 0.75, 1],
  [8.6, 2.2, -17, 0.6, 0],
  [-10, 6.5, -14, 0.9, 1],
  [1.2, 9.4, -22, 1.1, 2],
  [-3.5, 6.2, 1.0, 0.36, 0],
  [-2.3, 8.6, -0.3, 0.55, 1],
  [-4.4, 11.5, 1.7, 0.7, 2],
];

function jellyfish(uniforms: Uniforms) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: waterUniforms(uniforms),
    vertexShader: /* glsl */ `
      attribute float aAlong;
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vColour;
      varying float vAlong;
      void main() {
        mat4 place = modelMatrix * instanceMatrix;
        float phase = float( gl_InstanceID ) * 2.4;
        float beat = sin( uTime * 1.5 + phase );
        vec3 p = position;
        if ( aAlong == 0.0 ) {
          p.xz *= 1.0 + 0.13 * beat * ( 1.0 - p.y );
          p.y *= 0.82 - 0.1 * beat;
        } else {
          p.xz *= 1.0 + 0.11 * sin( uTime * 1.5 + phase - aAlong * 3.0 );
          p.x += sin( uTime * 1.1 + phase + aAlong * 5.0 ) * 0.22 * aAlong;
          p.z += cos( uTime * 0.9 + phase + aAlong * 4.0 ) * 0.2 * aAlong;
        }
        vec4 world = place * vec4( p, 1.0 );
        vWorld = world.xyz;
        vNormal = normalize( mat3( place ) * normal );
        vColour = instanceColor;
        vAlong = aAlong;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBio;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vColour;
      varying float vAlong;
      void main() {
        vec3 view = normalize( cameraPosition - vWorld );
        float rim = pow( 1.0 - abs( dot( view, normalize( vNormal ) ) ), 2.0 );
        float glow = vAlong == 0.0 ? 0.05 + rim * 0.5 : 0.16 * ( 1.0 - vAlong );
        float dist = length( vWorld - cameraPosition );
        gl_FragColor = vec4( vColour * glow * ( 0.55 + uBio ) * exp( -max( dist - 4.0, 0.0 ) * 0.05 ), 1.0 );
      }
    `,
  });
  const geometry = jellyGeometry();
  const mesh = new THREE.InstancedMesh(geometry, material, JELLIES.length);
  mesh.frustumCulled = false;
  const hues = [new THREE.Color(0.2, 0.85, 1.0), new THREE.Color(1.0, 0.4, 0.7), new THREE.Color(0.55, 0.5, 1.0)];
  const dummy = new THREE.Object3D();
  JELLIES.forEach(([, , , , hue], i) => mesh.setColorAt(i, hues[hue]));
  return {
    mesh,
    update(time: number) {
      JELLIES.forEach(([x, y, z, size], i) => {
        const bob = Math.sin(time * 1.5 + i * 2.4);
        dummy.position.set(x + Math.sin(time * 0.09 + i) * 0.8, y + Math.sin(time * 0.17 + i * 1.3) * 0.9 - bob * 0.06, z + Math.cos(time * 0.07 + i) * 0.5);
        dummy.rotation.set(Math.sin(time * 0.23 + i) * 0.16, 0, Math.cos(time * 0.19 + i * 2) * 0.16);
        dummy.scale.setScalar(size);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// The rest of the hotel
// ---------------------------------------------------------------------------

function otherRooms(uniforms: Uniforms) {
  const group = new THREE.Group();
  const hull = new THREE.ShaderMaterial({
    uniforms: waterUniforms(uniforms),
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        vNormal = normalize( mat3( modelMatrix ) * normal );
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${WATER_GLSL}
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize( vNormal );
        vec3 colour = vec3( 0.05, 0.045, 0.035 ) * ( vec3( 0.02, 0.08, 0.11 ) + floodLight( vWorld, n ) + eyeLight( vWorld, n ) ) + vec3( 0.0, 0.002, 0.004 ) * ( n.y + 1.0 );
        gl_FragColor = vec4( throughWater( colour, vWorld ) * 0.82, 1.0 );
      }
    `,
  });
  const lamp = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vec4 world = modelMatrix * instanceMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        vUv = uv;
        vSeed = fract( float( gl_InstanceID ) * 0.618 );
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        float d = length( vUv - 0.5 ) * 2.0;
        float cross = smoothstep( 0.03, 0.07, abs( vUv.x - 0.5 ) ) * smoothstep( 0.03, 0.07, abs( vUv.y - 0.5 ) );
        vec3 warm = mix( vec3( 1.0, 0.55, 0.2 ), vSeed > 0.82 ? vec3( 0.3, 0.9, 0.8 ) : vec3( 1.0, 0.75, 0.42 ), vSeed );
        float on = vSeed < 0.22 ? 0.07 : 0.75 + 0.25 * step( 0.02, fract( sin( floor( uTime * 0.2 + vSeed * 9.0 ) * 91.7 ) * 43.1 ) );
        float dist = length( vWorld - cameraPosition );
        gl_FragColor = vec4( warm * on * ( 0.35 + 0.65 * cross ) * smoothstep( 1.0, 0.85, d ) * exp( -dist * 0.022 ) * 1.5 + vec3( 0.002, 0.015, 0.025 ), 1.0 );
      }
    `,
    uniforms: { uTime: uniforms.uTime },
  });

  const windows: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const rand = random(44);
  const tower = (x: number, z: number, radius: number, height: number) => {
    const base = seabedHeight(x, z) - 1;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.18, height, 24), hull);
    shaft.position.set(x, base + height / 2, z);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.08, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hull);
    cap.position.set(x, base + height, z);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, radius * 1.6, 8), hull);
    spire.position.set(x, base + height + radius * 1.6, z);
    group.add(shaft, cap, spire);
    for (let y = base + 2.2; y < base + height - 0.8; y += 1.9) {
      for (let k = -2; k <= 2; k++) {
        if (rand() < 0.3) continue;
        const a = k * 0.44 - Math.atan2(x, -z);
        const r = radius * lerp(1.18, 1, (y - base) / height) + 0.04;
        dummy.position.set(x + Math.sin(a) * r, y, z + Math.cos(a) * r);
        dummy.lookAt(x + Math.sin(a) * 99, y, z + Math.cos(a) * 99);
        dummy.scale.setScalar(0.36);
        dummy.updateMatrix();
        windows.push(dummy.matrix.clone());
      }
    }
    return base + height;
  };
  tower(10.5, -36, 1.9, 14);
  tower(16.5, -44, 2.8, 21);
  tower(3.5, -54, 1.7, 21);
  tower(-23, -48, 2.6, 17);
  // the covered ways between them
  const tube = (from: [number, number, number], to: [number, number, number]) => {
    const curve = new THREE.LineCurve3(new THREE.Vector3(...from), new THREE.Vector3(...to));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.45, 8), hull));
  };
  tube([10.5, 7, -36], [16.5, 8, -44]);
  tube([3.5, 11, -54], [16.5, 12, -44]);
  tube([10.5, 1.5, -36], [24, 0.5, -20]);
  const lights = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), lamp, windows.length);
  windows.forEach((m, i) => lights.setMatrixAt(i, m));
  lights.computeBoundingSphere();
  group.add(lights);
  return group;
}

// ---------------------------------------------------------------------------

export function createSea(hill: Hill, uniforms: Uniforms) {
  const group = new THREE.Group();
  const stir = { value: 0 };
  const scale = { value: 1000 };
  const rand = random(63);

  group.add(backdrop(uniforms));
  group.add(seabed(uniforms));
  const rock = groundMaterial(uniforms, true);
  hill.rocks.forEach((geometry) => group.add(scatter(geometry, rock, 34, rand, [0.18, 1.5], 46)));
  const garden: [string, number, [number, number]][] = [
    ["flora_branch", 46, [0.7, 1.9]],
    ["flora_fan", 36, [0.7, 2.1]],
    ["flora_sponge", 40, [0.6, 1.6]],
    ["flora_anemone", 52, [0.6, 1.5]],
    ["flora_kelp", 58, [0.9, 2.2]],
    ["flora_brain", 24, [0.6, 1.6]],
  ];
  for (const [name, count, size] of garden) {
    const flora = hill.flora.get(name);
    if (flora) group.add(scatter(flora.geometry, flora.material, count, rand, size, 34));
  }
  group.add(snow(uniforms, 3600, [-15, -3.4, -27], [30, 14, 22.6], 71, stir, scale));
  group.add(snow(uniforms, 700, [-7, 4.75, -3], [8, 9, 7], 72, stir, scale));
  const fish = shoals(uniforms);
  const jellies = jellyfish(uniforms);
  group.add(fish.mesh, jellies.mesh, otherRooms(uniforms));

  return {
    group,
    update(time: number, state: { flee: number; stir: number; camera: THREE.PerspectiveCamera; pixelHeight: number }) {
      stir.value = state.stir;
      scale.value = state.pixelHeight * 0.5 * state.camera.projectionMatrix.elements[5];
      fish.update(time, state.flee);
      jellies.update(time);
    },
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | undefined;
        material?.dispose?.();
      });
    },
  };
}

export type Sea = ReturnType<typeof createSea>;
