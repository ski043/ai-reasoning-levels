/*
 * Sand with ripples, rocks and the black smoker chimneys. They are lit by the
 * water, by whatever grows on them, and by the warm light from our window.
 */
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  Builder, fbm, mesh, noise3, oceanMaterial, quadInstances, rng, terrainHeight,
  type Part, type Quality, type Shared,
} from "./common";
import { inReservedBox, PALETTE, type Layout } from "./layout";

const _c = new THREE.Color();

/** Light the glowing creatures cast on a point of the ground. */
function bakeGlow(layout: Layout, geometry: THREE.BufferGeometry, scale: number) {
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    _c.setRGB(0, 0, 0);
    for (const g of layout.glows) {
      const dx = g.x - x, dz = g.z - z;
      if (Math.abs(dx) > g.radius * 3 || Math.abs(dz) > g.radius * 3) continue;
      const dy = g.y - y;
      const d2 = (dx * dx + dy * dy + dz * dz) / (g.radius * g.radius);
      if (d2 > 6) continue;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const facing = 0.35 + 0.65 * Math.max(0, (n.getX(i) * dx + n.getY(i) * dy + n.getZ(i) * dz) / len);
      const w = g.power * facing * Math.exp(-d2 * 1.5);
      _c.r += g.color.r * w;
      _c.g += g.color.g * w;
      _c.b += g.color.b * w;
    }
    out[i * 3] = _c.r * scale;
    out[i * 3 + 1] = _c.g * scale;
    out[i * 3 + 2] = _c.b * scale;
  }
  geometry.setAttribute("aGlow", new THREE.BufferAttribute(out, 3));
}

const VERTEX = /* glsl */ `
  attribute vec3 aGlow;
  attribute vec4 aData; // chimneys: x = 1, y = height along the pipe
  varying vec2 vVent;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vGlow;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normal;
    vGlow = aGlow;
    vVent = aData.xy;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const LIGHTING = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vGlow;
  varying vec2 vVent;

  vec3 groundLight(vec3 p, vec3 n) {
    vec3 light = vec3(0.030, 0.120, 0.205) * (0.30 + 0.70*max(n.y, 0.0)) * (1.0 - 0.62*uDark);
    // the lamps of our own room, spilling through the round window
    vec3 L = vec3(0.0, 1.85, -4.2) - p;
    float dist = length(L); L /= dist;
    float spot = smoothstep(0.62, 0.97, dot(-L, vec3(0.0, -0.3846, -0.9231)));
    light += vec3(1.0, 0.56, 0.24) * uLamp * spot * max(dot(n, L), 0.0) * 5.2 / (1.0 + 0.085*dist*dist);
    // bioluminescence pooled around whatever grows here
    float breathe = 0.82 + 0.18*sin(uTime*0.9 + p.x*1.7 + p.z*1.3);
    light += vGlow * (0.10 + 0.72*uDark) * breathe * (1.0 - 0.85*uPresence);
    light += vec3(0.10, 0.85, 0.95) * tapWave(p) * 0.9;
    return light;
  }
`;

export function createSeabed(shared: Shared, layout: Layout, quality: Quality): Part {
  const low = quality === "low";
  const objects: THREE.Object3D[] = [];

  /* sand */
  {
    const nx = low ? 72 : 104;
    const nz = low ? 56 : 82;
    const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
    const index: number[] = [];
    let k = 0;
    for (let j = 0; j <= nz; j++) {
      const v = j / nz;
      const z = -4.52 - 67 * Math.pow(v, 1.6);
      for (let i = 0; i <= nx; i++) {
        const u = (i / nx) * 2 - 1;
        const x = Math.sign(u) * 52 * Math.pow(Math.abs(u), 1.6);
        positions[k++] = x;
        positions[k++] = terrainHeight(x, z);
        positions[k++] = z;
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        const b = a + 1;
        const d = a + nx + 1;
        const e = d + 1;
        index.push(a, b, d, b, e, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    bakeGlow(layout, geometry, 0.9);
    const material = oceanMaterial(shared, {
      vertex: VERTEX,
      fragment: /* glsl */ `
        ${LIGHTING}
        void main() {
          vec3 p = vWorld;
          float fade = 1.0 - smoothstep(12.0, 30.0, vFogDepth);
          // wind-blown ripples, here shaped by slow currents
          float warp = noise2(p.xz*0.31)*15.0 + noise2(p.xz*0.95)*4.0;
          vec2 rd = normalize(vec2(0.62, 1.0));
          float phase = dot(p.xz, rd)*11.5 + warp;
          // ripples come in patches, between stretches of smooth silt
          float strength = (0.18 + 0.82*smoothstep(0.34, 0.70, noise2(p.xz*0.37 + 4.0))) * fade;
          float slope = (cos(phase) + 0.30*cos(phase*2.0)) * strength;
          vec3 n = normalize(normalize(vNormal) + vec3(rd.x, 0.0, rd.y)*slope*0.33);
          float lumps = noise2(p.xz*2.3);
          n = normalize(n + vec3(lumps - 0.5, 0.0, noise2(p.xz*2.3 + 9.0) - 0.5)*0.16);
          float grain = noise2(p.xz*23.0);
          vec3 albedo = mix(vec3(0.120, 0.132, 0.148), vec3(0.215, 0.198, 0.176), noise2(p.xz*0.75)*0.75 + lumps*0.25);
          albedo *= 0.84 + 0.32*mix(0.5, grain, fade);
          albedo *= 0.90 + 0.14*sin(phase - 0.6)*strength;
          // a scatter of shell grit and dark nodules, each one round
          vec2 gc = floor(p.xz*13.0);
          float gh = hash12(gc);
          if (gh > 0.88) {
            vec2 off = vec2(hash12(gc + 7.1), hash12(gc + 3.7)) - 0.5;
            float d = length(fract(p.xz*13.0) - 0.5 - off*0.45);
            albedo *= 1.0 + fade*smoothstep(0.26, 0.10, d)*(gh > 0.95 ? 0.55 : -0.38);
          }
          vec3 col = albedo * groundLight(p, n);
          // glittering grains that answer in the dark
          vec2 cell = floor(p.xz*11.0);
          float h = hash12(cell);
          if (h > 0.986) {
            vec2 q = fract(p.xz*11.0) - 0.5;
            float tw = pow(max(0.5 + 0.5*sin(uTime*(0.6 + h*1.7) + h*613.0), 0.0), 6.0);
            col += mix(vec3(0.1, 0.9, 0.8), vec3(0.25, 0.45, 1.0), fract(h*91.0))
              * smoothstep(0.3, 0.0, length(q)) * tw * uDark * 1.5 * fade * (1.0 - uPresence);
          }
          vec3 dir = normalize(p - cameraPosition);
          col = mix(col, waterColor(dir), fogAmount(0.92));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    objects.push(mesh(geometry, material));
  }

  /* rocks and chimneys */
  {
    const b = new Builder();
    const bases = [1, 3, 6].map((detail) => {
      const g = new THREE.IcosahedronGeometry(1, detail);
      g.deleteAttribute("uv");
      g.deleteAttribute("normal");
      const merged = mergeVertices(g);
      g.dispose();
      return merged;
    });
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const planes = Array.from({ length: 9 }, () => new THREE.Vector3());
    const depth = new Array<number>(9).fill(1);
    for (const rock of layout.rocks) {
      const big = Math.max(rock.sx, rock.sy);
      const base = bases[big > 1.6 ? 2 : big > 0.45 ? (low ? 0 : 1) : 0].clone();
      const p = base.attributes.position;
      // a few random cleavage planes give the boulder flat faces and edges
      const cuts = rng(Math.floor(rock.seed * 977));
      for (let k = 0; k < 9; k++) {
        planes[k].set(cuts() - 0.5, cuts() - 0.5, cuts() - 0.5).normalize();
        depth[k] = 0.62 + cuts() * 0.3;
      }
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        for (let k = 0; k < 9; k++) {
          const over = v.dot(planes[k]) - depth[k];
          if (over > 0) v.addScaledVector(planes[k], -over * 0.9);
        }
        // ledges: stacked beds of old lava
        if (big > 0.45) v.y += (Math.round(v.y * 3.6) / 3.6 - v.y) * 0.42;
        const n =
          (fbm(v.x * 1.7 + rock.seed, v.y * 1.7, v.z * 1.7) - 0.5) * 0.85 +
          (0.5 - Math.abs(noise3(v.x * 3.8, v.y * 3.8 + rock.seed, v.z * 3.8) - 0.5) * 2) * 0.13 +
          // horizontal strata
          Math.sin(v.y * 13 + noise3(v.x * 2, v.y, v.z * 2 + rock.seed) * 4) * 0.028;
        v.multiplyScalar(1.12 + n);
        p.setXYZ(i, v.x, v.y, v.z);
      }
      base.computeVertexNormals();
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rock.yaw);
      m.compose(
        new THREE.Vector3(rock.x, rock.y, rock.z),
        q,
        new THREE.Vector3(rock.sx, rock.sy, rock.sz),
      );
      b.add(base, m, 0, big < 0.2 ? 1 : 0, rock.seed); // s = 1 marks a pebble
    }
    bases.forEach((g) => g.dispose());

    for (const arch of layout.arches) {
      const g = new THREE.TorusGeometry(arch.radius, arch.radius * 0.24, low ? 9 : 14, low ? 36 : 56, Math.PI);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        // swell the feet, roughen everything
        const a = Math.atan2(v.y, v.x);
        const cx = Math.cos(a) * arch.radius, cy = Math.sin(a) * arch.radius;
        const bulk = 1 + 0.9 * Math.pow(1 - Math.max(0, Math.sin(a)), 3) +
          (fbm(v.x * 1.6 + 9, v.y * 1.6, v.z * 1.6) - 0.5) * 1.5 +
          (0.5 - Math.abs(noise3(v.x * 4, v.y * 4, v.z * 4) - 0.5) * 2) * 0.22;
        p.setXYZ(i, cx + (v.x - cx) * bulk, cy + (v.y - cy) * bulk, v.z * bulk);
      }
      g.computeVertexNormals();
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, arch.yaw);
      m.compose(new THREE.Vector3(arch.x, arch.y, arch.z), q, new THREE.Vector3(1, 1.1, 1));
      b.add(g, m, 0, 0, 3);
    }

    for (const ch of layout.chimneys) {
      const h = ch.size * 1.9;
      b.tube(
        (s, out) =>
          out.set(
            ch.x + Math.sin(s * 3 + ch.seed) * 0.14 * s,
            ch.y - 0.1 + s * h,
            ch.z + Math.cos(s * 4 + ch.seed) * 0.12 * s,
          ),
        (s) =>
          ch.size * (0.5 - 0.34 * Math.pow(s, 0.6) + 0.1 * noise3(s * 9, ch.seed, 0) + (s > 0.95 ? 0.05 : 0)),
        26, 14, 1, ch.seed,
      );
    }
    const geometry = b.build();
    // roughen the chimneys
    const p = geometry.attributes.position;
    const data = geometry.attributes.aData;
    const nrm = geometry.attributes.normal;
    const v2 = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      if (data.getX(i) < 0.5) continue;
      v2.fromBufferAttribute(p, i);
      const n = (noise3(v2.x * 6, v2.y * 6, v2.z * 6) - 0.5) * 0.14;
      p.setXYZ(i, v2.x + nrm.getX(i) * n, v2.y + nrm.getY(i) * n, v2.z + nrm.getZ(i) * n);
    }
    bakeGlow(layout, geometry, 0.55);
    const material = oceanMaterial(shared, {
      vertex: VERTEX,
      fragment: /* glsl */ `
        ${LIGHTING}
        void main() {
          vec3 p = vWorld;
          vec3 ng = normalize(vNormal);
          float a = noise3(p*4.0), c = noise3(p*19.0);
          vec3 n = normalize(ng + (vec3(a, noise3(p*4.0+13.0), noise3(p*4.0+29.0)) - 0.5)*0.55);
          // strata: thin beds that catch the light on their upper edge
          float bed = p.y*19.0 + noise3(p*0.9)*7.0;
          n = normalize(n + vec3(0.0, cos(bed)*0.30, 0.0));
          // cold slate basalt
          vec3 albedo = mix(vec3(0.032, 0.048, 0.072), vec3(0.082, 0.096, 0.118), smoothstep(0.3, 0.7, noise3(p*1.3)));
          albedo *= 0.72 + 0.56*c;
          albedo *= 0.86 + 0.20*sin(bed);
          // crevices stay black
          albedo *= 1.0 - 0.55*smoothstep(0.09, 0.0, abs(noise3(p*2.6 + 7.0) - 0.5));
          // crusts of sponge and coralline algae
          float crust = smoothstep(0.64, 0.70, noise3(p*2.1 + 11.0) + (c - 0.5)*0.30) * (1.0 - vVent.x);
          vec3 crustColor = mix(vec3(0.130, 0.052, 0.060), vec3(0.062, 0.048, 0.140), smoothstep(0.45, 0.55, noise3(p*0.7 + 3.0)));
          albedo = mix(albedo, crustColor*(0.6 + 0.8*c), crust);
          // pale silt settles on whatever faces up
          float silt = smoothstep(0.55, 0.88, ng.y + (c - 0.5)*0.35 + (a - 0.5)*0.35);
          albedo = mix(albedo, vec3(0.150, 0.156, 0.158)*(0.85 + 0.3*c), silt*0.72);
          // the little stones on the sand are pale, not holes in it
          if (vVent.x < 0.5) albedo = mix(albedo, vec3(0.135, 0.130, 0.125)*(0.7 + 0.6*c), vVent.y*0.65);
          vec3 light = groundLight(p, n);
          // the faint blue that falls from above shapes the tops
          float up = max(n.y, 0.0);
          light += vec3(0.012, 0.075, 0.140) * up*up * (1.0 - 0.6*uDark) * (1.0 - 0.6*uPresence);
          vec3 col = albedo * light;
          vec3 v = normalize(cameraPosition - p);
          float rim = pow(max(1.0 - max(dot(ng, v), 0.0), 0.0), 3.0);
          col += vec3(0.0022, 0.016, 0.032) * rim * (0.45 + 0.55*max(ng.y, 0.0)) * (1.0 - 0.6*uDark);
          col += crustColor * crust * c * uDark * 0.22 * (1.0 - uPresence);
          // tiny polyps encrusting the rock, lit only for adapted eyes
          vec3 cell = floor(p*16.0);
          float h = hash13(cell);
          float patchy = smoothstep(0.56, 0.78, noise3(p*1.9 + 5.0));
          if (h > 0.90) {
            float d = length(fract(p*16.0) - 0.5);
            vec3 tint = noise3(p*0.6) > 0.5 ? vec3(0.05, 0.9, 0.85) : vec3(0.55, 0.16, 1.0);
            col += tint * smoothstep(0.5, 0.1, d) * patchy * (0.03 + 1.1*uDark) * (1.0 - uPresence)
              * (0.6 + 0.4*sin(uTime*1.3 + h*170.0));
          }
          vec3 dir = normalize(p - cameraPosition);
          col = mix(col, waterColor(dir), fogAmount(0.92));
          // black smokers: a glowing throat and molten seams below it
          if (vVent.x > 0.5) {
            float s = vVent.y;
            float seam = smoothstep(0.035, 0.0, abs(noise3(p*vec3(5.0, 2.0, 5.0)) - 0.5));
            float embers = smoothstep(0.40, 0.75, noise3(p*14.0 + vec3(0.0, -uTime*0.8, 0.0)));
            float throb = 0.78 + 0.22*sin(uTime*2.3 + p.y*7.0 + p.x*3.0);
            float lip = smoothstep(0.90, 1.0, s);
            col += mix(vec3(0.8, 0.12, 0.015), vec3(1.0, 0.45, 0.08), embers)
              * (lip*lip*(0.15 + 1.1*embers) + seam*s*s*0.55)
              * throb * (0.55 + 0.45*uDark) * (1.0 - fogAmount(0.55));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    objects.push(mesh(geometry, material));
  }

  /* shimmering hot water rising from the chimneys */
  {
    const per = low ? 26 : 46;
    const count = per * layout.chimneys.length;
    const origin = new Float32Array(count * 3);
    const rand = new Float32Array(count * 4);
    const r = rng(77);
    let i = 0;
    for (const ch of layout.chimneys) {
      for (let j = 0; j < per; j++, i++) {
        origin.set([ch.x + Math.sin(3 + ch.seed) * 0.14, ch.y + ch.size * 1.82, ch.z + Math.cos(4 + ch.seed) * 0.12], i * 3);
        rand.set([j / per, r(), r(), ch.size], i * 4);
      }
    }
    const material = oceanMaterial(shared, {
      blend: "premultiplied",
      vertex: /* glsl */ `
        attribute vec3 iOrigin;
        attribute vec4 iRand;
        varying vec2 vUv;
        varying float vLife;
        varying float vSeed;
        void main() {
          float life = fract(iRand.x + uTime*0.085);
          vec3 p = iOrigin;
          p.y += life*(2.6 + 1.6*iRand.w);
          float spread = 0.05 + life*life*0.9;
          p.x += (noise2(vec2(iRand.y*40.0, uTime*0.25 + life*3.0)) - 0.5)*spread*2.0 + life*life*0.9;
          p.z += (noise2(vec2(iRand.z*40.0, uTime*0.22 + life*3.0)) - 0.5)*spread*2.0;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          float size = (0.14 + life*1.0) * (0.6 + 0.5*iRand.w);
          mvPosition.xy += position.xy * size;
          gl_Position = projectionMatrix * mvPosition;
          vUv = position.xy * 2.0;
          vLife = life;
          vSeed = iRand.y;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec2 vUv;
        varying float vLife;
        varying float vSeed;
        void main() {
          float r = length(vUv);
          float puff = smoothstep(1.0, 0.15, r) * (0.55 + 0.9*noise2(vUv*2.3 + vSeed*40.0 + vLife*4.0));
          float a = puff * 0.30 * smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
          vec3 smoke = vec3(0.004, 0.012, 0.019) * (1.0 - 0.5*uDark);
          vec3 ember = vec3(1.0, 0.27, 0.05) * pow(1.0 - vLife, 7.0) * (0.35 + 0.65*uDark);
          float fade = 1.0 - fogAmount(0.8);
          gl_FragColor = vec4((smoke*a + ember*a*0.9) * fade, a*fade);
        }
      `,
    });
    objects.push(mesh(quadInstances(count, { iOrigin: [origin, 3], iRand: [rand, 4] }), material, -38));
  }

  /* polyps: hundreds of pin lights that only appear in the dark */
  {
    const count = low ? 600 : 1400;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const rand = new Float32Array(count * 2);
    const r = rng(9);
    const colors = [PALETTE.cyan, PALETTE.aqua, PALETTE.cyan, PALETTE.blue, PALETTE.violet, PALETTE.magenta, PALETTE.lime];
    let cx = 0, cz = -12, color = colors[0];
    for (let i = 0; i < count; i++) {
      if (i % 14 === 0) {
        cx = (r() - 0.5) * 44;
        cz = -6 - Math.pow(r(), 1.3) * 40;
        color = colors[Math.floor(r() * colors.length)];
      }
      const x = cx + (r() - 0.5) * 1.7 * r();
      const z = Math.min(-5, cz + (r() - 0.5) * 1.7 * r());
      let y = terrainHeight(x, z) + 0.015 + r() * r() * 0.12;
      for (const rock of layout.rocks) {
        const dx = (x - rock.x) / rock.sx, dz = (z - rock.z) / rock.sz;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.85) y = Math.max(y, rock.y + rock.sy * Math.sqrt(1 - d2) * 1.02);
      }
      if (inReservedBox(x, z)) y = Math.min(y, -1.12);
      pos.set([x, y, z], i * 3);
      color.toArray(col, i * 3);
      rand.set([r(), r()], i * 2);
    }
    const material = oceanMaterial(shared, {
      blend: "add",
      vertex: /* glsl */ `
        attribute vec3 iPos;
        attribute vec3 iColor;
        attribute vec2 iRand;
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float on = smoothstep(iRand.x*0.75, iRand.x*0.75 + 0.25, uDark + 0.06);
          float tw = 0.65 + 0.35*sin(uTime*(0.5 + iRand.y*1.6) + iRand.x*40.0);
          float hide = max(uPresence, startle(iPos, 3.5));
          float wave = tapWave(iPos);
          float dim;
          vec4 mvPosition = billboard(iPos, 0.045 + 0.055*iRand.y*iRand.y, dim);
          gl_Position = projectionMatrix * mvPosition;
          vUv = position.xy * 2.0;
          vColor = iColor * (on * tw * (0.20 + 1.5*uDark) * (1.0 - hide) + wave*0.9) * dim;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float r2 = dot(vUv, vUv);
          float a = smoothstep(0.22, 0.02, r2) + 0.22*max(0.0, 1.0 - r2)*(1.0 - r2);
          gl_FragColor = vec4(vColor * a * (1.0 - fogAmount(0.55)), 1.0);
        }
      `,
    });
    objects.push(
      mesh(quadInstances(count, { iPos: [pos, 3], iColor: [col, 3], iRand: [rand, 2] }), material, -30),
    );
  }

  return { objects };
}
