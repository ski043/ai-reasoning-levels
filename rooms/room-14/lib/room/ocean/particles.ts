/*
 * Marine snow, the far plankton that turns into a sky of stars in the dark,
 * and the rings of sparks that answer a knock on the glass.
 */
import {
  mesh, oceanMaterial, quadInstances, rng,
  type Part, type Quality, type Shared,
} from "./common";

const SPRITE_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0) discard;
    float a = smoothstep(0.30, 0.03, r2) + 0.16*(1.0 - r2)*(1.0 - r2);
    gl_FragColor = vec4(vColor * a, 1.0);
  }
`;

function snow(shared: Shared, count: number) {
  const r = rng(2001);
  const seed = new Float32Array(count * 3);
  const rand = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // denser close to the window, where each flake can be seen
    seed.set([r(), r(), Math.pow(r(), 1.45)], i * 3);
    rand.set([r(), r(), r(), r()], i * 4);
  }
  const material = oceanMaterial(shared, {
    blend: "add",
    vertex: /* glsl */ `
      attribute vec3 iSeed;
      attribute vec4 iRand;
      uniform float uSwirl;
      uniform vec3 uBeamPos;
      uniform vec3 uBeamDir;
      uniform float uBeam;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vec3 size = vec3(22.0, 10.5, 16.5);
        vec3 origin = vec3(-11.0, -2.0, -21.2);
        vec3 p = vec3(iSeed.x, iSeed.y, 1.0 - iSeed.z) * size;
        p.x += uTime*0.028 + sin(uTime*0.13 + iRand.x*40.0 + p.y)*0.22;
        p.y -= uTime*(0.030 + 0.050*iRand.y);
        p.z += cos(uTime*0.11 + iRand.z*40.0)*0.20;
        p.xy = mod(p.xy, size.xy);
        p += origin;
        // the water turns around whatever has arrived
        vec2 centre = vec2(0.0, 1.85);
        vec2 d = p.xy - centre;
        float radius = length(d);
        float a = uSwirl * (1.7/(1.0 + radius*0.42)) * (0.75 + 0.5*iRand.w);
        float c = cos(a), s = sin(a);
        p.xy = centre + mat2(c, s, -s, c)*d;
        p.z = min(p.z, -4.6);

        float flake = 0.009 + 0.028*pow(iRand.w, 4.0);
        float dim;
        vec4 mvPosition = billboard(p, flake, dim);
        gl_Position = projectionMatrix * mvPosition;
        vUv = position.xy*2.0;

        vec3 col = vec3(0.13, 0.27, 0.38) * (1.0 - 0.45*uDark);
        vec3 L = vec3(0.0, 1.85, -4.2) - p;
        float ld = length(L); L /= ld;
        float spot = smoothstep(0.55, 0.97, dot(-L, vec3(0.0, -0.30, -0.954)));
        col += vec3(1.0, 0.68, 0.40) * uLamp * spot * 0.95/(1.0 + 0.32*ld*ld);
        // some flakes are alive
        if (iRand.z > 0.86) {
          float tw = pow(max(0.5 + 0.5*sin(uTime*(0.7 + iRand.x*2.0) + iRand.y*50.0), 0.0), 4.0);
          col += mix(vec3(0.05, 0.9, 0.85), vec3(0.3, 0.4, 1.0), iRand.x) * tw * uDark * 1.5 * (1.0 - uPresence);
        }
        // caught in the shuttle's headlamp
        if (uBeam > 0.001) {
          vec3 q = p - uBeamPos;
          float along = dot(q, uBeamDir);
          if (along > 0.0 && along < 9.0) {
            float off = length(q - uBeamDir*along);
            float cone = 0.12 + along*0.20;
            col += vec3(0.75, 0.92, 1.0) * uBeam * smoothstep(cone, cone*0.35, off) * (1.0 - along/9.0) * 1.5;
          }
        }
        col += vec3(0.15, 0.95, 1.0) * tapWave(p) * 0.5;
        vColor = col * dim * smoothstep(-4.6, -5.3, p.z);
        #include <fog_vertex>
        vColor *= 1.0 - fogAt(mvPosition.z, 0.8);
      }
    `,
    fragment: SPRITE_FRAGMENT,
  });
  return mesh(quadInstances(count, { iSeed: [seed, 3], iRand: [rand, 4] }), material, -8);
}

function stars(shared: Shared, count: number) {
  const r = rng(2002);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const rand = new Float32Array(count * 4);
  const colors: [number, number, number][] = [
    [0.05, 0.9, 1.0], [0.05, 1.0, 0.6], [0.05, 0.75, 1.0], [0.12, 0.35, 1.0],
    [0.45, 0.2, 1.0], [0.05, 1.0, 0.85], [0.75, 0.95, 1.0],
  ];
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < count; i++) {
    const clustered = r() < 0.34;
    if (i % 40 === 0 || (i < 5 && i > 0)) {
      cz = -9 - r() * 44;
      cx = (r() - 0.5) * (14 - cz) * 1.3;
      cy = -0.5 + r() * (6 - cz * 0.3);
    }
    let x, y, z;
    if (clustered) {
      const g = () => (r() + r() + r() - 1.5) * 1.3;
      x = cx + g() * 1.6;
      y = cy + g() * 0.6;
      z = cz + g();
    } else {
      z = -6.5 - 52 * Math.pow(r(), 0.8);
      x = (r() - 0.5) * (12 - z * 1.7);
      y = -1.3 + Math.pow(r(), 1.15) * (6 - z * 0.45);
    }
    y = Math.max(y, -1.4);
    z = Math.min(z, -6);
    pos.set([x, y, z], i * 3);
    col.set(colors[Math.floor(Math.pow(r(), 1.3) * colors.length)], i * 3);
    rand.set([r(), r(), r(), r()], i * 4);
  }
  const material = oceanMaterial(shared, {
    blend: "add",
    vertex: /* glsl */ `
      attribute vec3 iPos;
      attribute vec3 iColor;
      attribute vec4 iRand;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vec3 p = iPos;
        p.x += sin(uTime*0.07 + iRand.x*30.0)*0.5;
        p.y += sin(uTime*0.09 + iRand.y*30.0)*0.32;
        // a few are there all along; the rest appear as the eyes adapt
        float threshold = iRand.z < 0.10 ? -0.3 : 0.05 + iRand.w*0.72;
        float on = smoothstep(threshold, threshold + 0.25, uDark);
        float tw = 0.55 + 0.45*sin(uTime*(0.4 + iRand.x*1.7) + iRand.y*60.0);
        tw = mix(1.0, tw*tw*1.4, step(0.35, iRand.x));
        float big = pow(iRand.y, 14.0);
        float flake = 0.030 + 0.034*iRand.x + 0.075*big;
        float dim;
        vec4 mvPosition = billboard(p, flake, dim);
        gl_Position = projectionMatrix * mvPosition;
        vUv = position.xy*2.0;
        float level = on * tw * (0.20 + 0.66*uDark + 0.75*big*uDark);
        // thinner towards the surface, and slow fronts of light roll through
        level *= 1.0 - 0.76*smoothstep(1.0, 9.0, p.y);
        float front = pow(max(0.5 + 0.5*sin(p.x*0.30 + p.z*0.23 - uTime*0.55 + sin(p.y*0.7)), 0.0), 12.0);
        level *= 1.0 + 2.0*front*uDark;
        float scatter = smoothstep(0.0, 1.0, uPresence*1.3 - iRand.w*0.3);
        level *= 1.0 - 0.96*scatter;
        vColor = iColor * level * mix(0.55, 1.0, dim) + vec3(0.3, 1.0, 1.0)*tapWave(p)*0.4;
        #include <fog_vertex>
        vColor *= 1.0 - fogAt(mvPosition.z, 0.42);
      }
    `,
    fragment: SPRITE_FRAGMENT,
  });
  return mesh(quadInstances(count, { iPos: [pos, 3], iColor: [col, 3], iRand: [rand, 4] }), material, -34);
}

function ripples(shared: Shared, per: number) {
  const r = rng(2003);
  const count = per * 4;
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    data.set([Math.floor(i / per), ((i % per) + r() * 0.8) / per, r(), r()], i * 4);
  }
  const material = oceanMaterial(shared, {
    blend: "add",
    vertex: /* glsl */ `
      attribute vec4 iData; // which knock, angle, random, random
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vec4 tap = uTaps[int(iData.x + 0.5)];
        float age = tap.w;
        vUv = position.xy*2.0;
        vColor = vec3(0.0);
        if (age > 3.6) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float angle = iData.y*TAU;
        // two rings and a loose spray around them
        float lane = iData.z < 0.60 ? 1.0 : (iData.z < 0.82 ? 0.56 : 0.15 + iData.w*1.2);
        float spread = 1.0 - exp(-age*1.7);
        float radius = 0.05 + spread*0.92*lane + (iData.w - 0.5)*(iData.z < 0.82 ? 0.05 : 0.14);
        angle += (iData.w - 0.5)*0.06 + age*0.14*(iData.z - 0.5);
        float loose = iData.z < 0.82 ? 0.10 : 0.45;
        vec3 p = tap.xyz + vec3(cos(angle)*radius, sin(angle)*radius, -0.05 - spread*iData.w*loose);
        p.y -= age*age*0.012*iData.w;
        p.z = min(p.z, -4.46);
        float tw = 0.45 + 0.55*sin(uTime*(6.0 + iData.w*9.0) + iData.y*300.0);
        float life = exp(-age*(0.9 + iData.w*0.9)) * smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(2.6, 3.6, age));
        float dim;
        vec4 mvPosition = billboard(p, 0.014 + 0.026*iData.w*iData.w, dim);
        gl_Position = projectionMatrix * mvPosition;
        vColor = mix(vec3(0.10, 0.95, 1.0), vec3(0.45, 1.0, 0.65), iData.w) * life * (0.6 + tw*tw) * 1.8;
        #include <fog_vertex>
      }
    `,
    fragment: SPRITE_FRAGMENT,
  });
  return mesh(quadInstances(count, { iData: [data, 4] }), material, -3);
}

/* the ring of light the knock itself leaves in the water behind the glass */
function shockRings(shared: Shared) {
  const slot = new Float32Array([0, 1, 2, 3]);
  const material = oceanMaterial(shared, {
    blend: "add",
    vertex: /* glsl */ `
      attribute float iSlot;
      varying vec2 vLocal;
      varying float vAge;
      void main() {
        vec4 tap = uTaps[int(iSlot + 0.5)];
        vAge = tap.w;
        float radius = 0.05 + (1.0 - exp(-tap.w*1.7))*0.92;
        vLocal = position.xy * 2.0 * (radius + 0.25);
        if (tap.w > 2.2) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec4 mvPosition = viewMatrix * vec4(tap.xyz + vec3(vLocal, -0.02), 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      varying vec2 vLocal;
      varying float vAge;
      void main() {
        float r = length(vLocal);
        float radius = 0.05 + (1.0 - exp(-vAge*1.7))*0.92;
        float wobble = (noise2(vec2(atan(vLocal.y, vLocal.x)*7.0, vAge*3.0)) - 0.5)*0.035;
        float x = r - radius + wobble;
        float band = exp(-x*x*1400.0) + 0.22*exp(-x*x*90.0)*step(x, 0.0);
        float second = exp(-(r - radius*0.56)*(r - radius*0.56)*2200.0)*0.5;
        float core = exp(-r*r*40.0)*exp(-vAge*6.0)*1.6;
        float fade = exp(-vAge*1.9)*smoothstep(0.0, 0.05, vAge);
        vec3 col = vec3(0.16, 0.85, 1.0)*((band + second)*fade*0.32 + core*0.4*smoothstep(0.0, 0.03, vAge));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return mesh(quadInstances(4, { iSlot: [slot, 1] }), material, -4);
}

export function createParticles(shared: Shared, quality: Quality): Part {
  const low = quality === "low";
  return {
    objects: [
      stars(shared, low ? 2400 : 4800),
      snow(shared, low ? 1500 : 3600),
      ripples(shared, low ? 130 : 280),
      shockRings(shared),
    ],
  };
}
