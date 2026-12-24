/*
 * A siphonophore: a ten metre colony that snakes through the upper water, with
 * a head of swimming bells and, along its stem, tufts of feeding polyps under
 * glassy bracts, each trailing long fishing lines. Everything is computed on
 * the GPU from one analytic path.
 */
import * as THREE from "three";
import { mesh, oceanMaterial, quadInstances, rng, type Part, type Quality, type Shared } from "./common";

export function createSiphonophore(shared: Shared, quality: Quality): Part {
  const count = quality === "low" ? 110 : 180;
  const spacing = 10.5 / count;

  const CHAIN = /* glsl */ `
    #define COUNT ${count.toFixed(1)}
    #define SPACING ${spacing.toFixed(5)}

    vec3 sipPath(float s) {
      float a = s*0.135;
      // long sweeps with a loose corkscrew in them
      return vec3(
        0.6 + 6.8*sin(a) + 0.9*sin(a*2.7) + 0.22*sin(s*2.05),
        4.0 + 0.85*sin(a*2.1 + 0.6) + 0.34*sin(s*1.15) + 0.24*cos(s*2.05),
        -14.6 + 2.9*cos(a*1.0) + 0.8*sin(a*3.0) + 0.3*cos(s*0.9));
    }
    /* position of the i-th link of the colony */
    vec3 link(float i) {
      float s = 3.2 + uTime*0.27 - i*SPACING;
      vec3 p = sipPath(s);
      float k = i / COUNT;
      p.y += sin(i*0.17 - uTime*1.25) * (0.04 + 0.20*k);
      p.z += cos(i*0.13 - uTime*0.95) * (0.03 + 0.14*k);
      p.x += sin(i*0.09 - uTime*0.7) * 0.07*k;
      float q = uPresence*uPresence*(3.0 - 2.0*uPresence);
      p += vec3(-13.0, 5.0, -9.0) * clamp(q*1.35 - k*0.3, 0.0, 1.0);
      return p;
    }
    vec3 chainColor(float k) {
      vec3 c = mix(vec3(0.10, 0.90, 1.0), vec3(0.16, 0.30, 1.0), smoothstep(0.05, 0.45, k));
      c = mix(c, vec3(0.62, 0.16, 1.0), smoothstep(0.40, 0.72, k));
      return mix(c, vec3(1.0, 0.18, 0.58), smoothstep(0.70, 1.0, k));
    }
    float chainPower(float i) {
      float signal = pow(max(sin(i*0.085 - uTime*2.3), 0.0), 16.0);
      return (mix(0.42, 1.35, uDark) + signal*mix(0.5, 2.1, uDark)) * (1.0 - 0.93*uPresence);
    }
  `;

  const head = Math.floor(count * 0.13); // links that carry swimming bells
  const EVERY = 9; // a cluster of polyps every so many links

  /* bells, polyps and bracts */
  const beads = (() => {
    const r = rng(808);
    let n = 0;
    const idx: number[] = [];
    const data: number[] = [];
    const push = (i: number, type: number, size: number, ox: number, oy: number, oz: number) => {
      idx.push(i, type);
      data.push(ox, oy, oz, size);
      n++;
    };
    for (let i = 0; i < count; i++) {
      if (i === 0) push(i, 2, 0.24, 0, 0.02, 0);
      else if (i < head) {
        // swimming bells packed in two staggered rows
        push(i, 1, 0.13 + 0.06 * Math.sin((i / head) * Math.PI), (r() - 0.5) * 0.04, (i % 2 === 0 ? 1 : -1) * 0.055, (r() - 0.5) * 0.04);
        if (i % 3 === 0) push(i, 0, 0.055, 0, 0, 0);
      } else {
        push(i, 0, 0.032 + 0.026 * r(), (r() - 0.5) * 0.03, (r() - 0.5) * 0.03, (r() - 0.5) * 0.03);
        if ((i - head) % EVERY === 0) {
          const grown = 0.65 + 0.35 * Math.min(1, (i - head) / (count * 0.3));
          for (let k = 0; k < 2; k++) {
            push(i, 3, (0.2 + 0.09 * r()) * grown, (r() - 0.5) * 0.14, 0.01 + (r() - 0.3) * 0.08, (r() - 0.5) * 0.14);
          }
          for (let k = 0; k < 6; k++) {
            push(i, k < 3 ? 2 : 0, (0.075 + 0.065 * r()) * grown, (r() - 0.5) * 0.2 * grown, (-0.04 - 0.13 * r()) * grown, (r() - 0.5) * 0.18 * grown);
          }
        }
      }
    }
    const material = oceanMaterial(shared, {
      blend: "add",
      vertex: /* glsl */ `
        attribute vec2 iIndex;
        attribute vec4 iData;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vType;
        ${CHAIN}
        void main() {
          float i = iIndex.x;
          float type = iIndex.y;
          vec3 p = link(i) + iData.xyz;
          float beat = sin(uTime*3.0 - i*0.7);
          float breathe = type > 0.5 && type < 1.5 ? 1.0 + 0.14*beat : 1.0;
          float dim;
          vec4 mvPosition = billboard(p, iData.w*breathe, dim);
          gl_Position = projectionMatrix * mvPosition;
          // bracts are leaves: each lies at its own angle and stirs
          float turn = type > 2.5 ? fract(iData.w*137.0 + iData.x*53.0)*TAU + sin(uTime*0.7 + i)*0.3 : 0.0;
          vec2 q = position.xy*2.0;
          vUv = vec2(q.x*cos(turn) - q.y*sin(turn), q.x*sin(turn) + q.y*cos(turn));
          vColor = chainColor(i/COUNT) * (chainPower(i) + tapWave(p)*1.2) * dim;
          vType = type;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vType;
        void main() {
          float r2 = dot(vUv, vUv);
          if (r2 > 1.0) discard;
          float r = sqrt(r2);
          vec3 col;
          if (vType < 0.5) {
            float core = smoothstep(0.34, 0.10, r);
            float halo = exp(-r2*5.0)*(1.0 - r2);
            col = vColor * (core*1.15 + halo*0.30) + vec3(core*core*length(vColor)*0.20);
          } else if (vType < 1.5) {
            // a glassy swimming bell, taller than wide, open at the bottom
            vec2 q = vUv*vec2(1.35, 1.0);
            float d = length(q);
            float shell = smoothstep(0.45, 0.86, d) * smoothstep(1.0, 0.88, d) * smoothstep(-0.75, 0.2, q.y);
            float fill = smoothstep(1.0, 0.2, d);
            float canal = smoothstep(0.09, 0.0, abs(abs(q.x) - 0.34*(1.0 - q.y*q.y))) * fill;
            col = vColor * (shell*0.30 + fill*0.10 + canal*0.34);
          } else if (vType < 2.5) {
            // feeding polyps glow warm
            float core = smoothstep(0.34, 0.06, r);
            col = vec3(1.0, 0.42, 0.22) * core * length(vColor) * 1.15 + vColor * exp(-r2*4.0) * (1.0 - r2) * 0.55;
          } else {
            vec2 q = vUv*vec2(2.3, 1.0);
            float d = length(q);
            float edge = smoothstep(0.55, 0.92, d) * smoothstep(1.0, 0.92, d);
            float rib = smoothstep(0.10, 0.0, abs(vUv.x)) * smoothstep(1.0, 0.3, abs(vUv.y));
            col = mix(vColor, vec3(length(vColor)*0.5), 0.3) * (edge*0.045 + smoothstep(1.0, 0.0, d)*0.14 + rib*0.14);
          }
          gl_FragColor = vec4(col * (1.0 - fogAmount(0.62)), 1.0);
        }
      `,
    });
    return mesh(
      quadInstances(n, { iIndex: [new Float32Array(idx), 2], iData: [new Float32Array(data), 4] }),
      material,
      -24,
    );
  })();

  /* the stem and the fishing lines hanging from it */
  const lines = (() => {
    const r = rng(909);
    const pos: number[] = []; // index along chain, s along line, side
    const info: number[] = []; // kind, length, seed
    const index: number[] = [];
    const strand = (segments: number, fill: (s: number) => [number, number], kind: number, len: number, seed: number) => {
      const start = pos.length / 3;
      for (let j = 0; j <= segments; j++) {
        const [i, s] = fill(j / segments);
        for (const side of [-1, 1]) {
          pos.push(i, s, side);
          info.push(kind, len, seed);
        }
      }
      for (let j = 0; j < segments; j++) {
        const q = start + j * 2;
        index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    };
    strand(count, (s) => [s * (count - 1), 0], 0, 0, 0);
    for (let i = head; i < count; i += EVERY) {
      // two long fishing lines from each cluster, and some short fuzz between
      strand(14, (s) => [i, s], 1, 0.7 + r() * 1.0, r());
      strand(10, (s) => [i + 0.4, s], 1, 0.45 + r() * 0.6, r());
      for (let k = 1; k < 4; k++) {
        const at = Math.min(count - 1, i + k * 2);
        strand(4, (s) => [at, s], 1, 0.14 + r() * 0.22, r());
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 3));
    geometry.setIndex(index);
    const material = oceanMaterial(shared, {
      blend: "add",
      side: THREE.DoubleSide,
      vertex: /* glsl */ `
        attribute vec3 aInfo;
        varying vec3 vColor;
        varying float vSide;
        ${CHAIN}
        vec3 node(float i, float s) {
          if (aInfo.x < 0.5) return link(i);
          // hanging lines drag behind along the path of the colony
          vec3 p = link(i + s*16.0);
          float len = aInfo.y;
          p.y -= s*len;
          p.x += sin(uTime*1.1 - s*5.0 + aInfo.z*40.0)*0.10*s*len;
          p.z += cos(uTime*0.9 - s*4.0 + aInfo.z*23.0)*0.08*s*len;
          return mix(link(i), p, smoothstep(0.0, 0.25, s));
        }
        void main() {
          float i = position.x, s = position.y;
          vec3 p = node(i, s);
          vec3 q = aInfo.x < 0.5 ? node(i + 0.6, s) - node(i - 0.6, s) : node(i, s + 0.08) - node(i, max(s - 0.08, 0.0));
          vec3 toCam = cameraPosition - p;
          vec3 across = normalize(cross(q, toCam));
          float width = aInfo.x < 0.5 ? 0.02 : 0.0042*(1.0 - 0.5*s);
          // long lines carry beads of stinging cells
          float knot = aInfo.x > 0.5 && aInfo.y > 0.55 ? pow(max(cos(s*44.0), 0.0), 16.0) : 0.0;
          width += knot*0.012;
          float minWidth = length(toCam)*0.0009;
          float dim = clamp(width/minWidth, 0.0, 1.0);
          p += across * max(width, minWidth) * position.z;
          float k = i/COUNT;
          float level = aInfo.x < 0.5 ? 0.66 : 0.12*(1.0 - s*0.8)
            + 0.75*smoothstep(0.12, 0.0, abs(fract(s*1.3 - uTime*0.35 + aInfo.z) - 0.5))*(1.0 - s*0.5);
          vColor = chainColor(k) * chainPower(i) * (level + knot*0.45) * dim;
          vSide = position.z;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec3 vColor;
        varying float vSide;
        void main() {
          gl_FragColor = vec4(vColor * (1.0 - vSide*vSide*0.8) * (1.0 - fogAmount(0.62)), 1.0);
        }
      `,
    });
    return mesh(geometry, material, -25);
  })();

  return { objects: [lines, beads] };
}
