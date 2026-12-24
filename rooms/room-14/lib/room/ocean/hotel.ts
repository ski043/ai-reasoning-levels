/*
 * The rest of the hotel, far out in the murk: domed and capsule rooms on
 * stilts, joined by glass corridors, with warm little windows and a beacon.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  Builder, mesh, oceanMaterial, quadInstances, rng, terrainHeight,
  type Part, type Shared,
} from "./common";

interface Pane {
  p: THREE.Vector3;
  n: THREE.Vector3;
  r: number;
  /** 0 porthole, 1 big window with mullions, 2 big window with someone at it, 3 corridor lamp */
  style: number;
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A soft cone of light in the water, apex at the origin, opening along -y. */
export function beamMaterial(shared: Shared, color: THREE.Color, strength: { value: number }, fogScale = 0.55) {
  return oceanMaterial(shared, {
    blend: "add",
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: color }, uStrength: strength },
    vertex: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vAlong;
      void main() {
        vAlong = 1.0 - uv.y; // the cone's apex has v = 1
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormal = mat3(modelMatrix) * normal;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vAlong;
      void main() {
        vec3 v = normalize(cameraPosition - vWorld);
        float soft = pow(abs(dot(normalize(vNormal), v)), 2.2);
        float motes = 0.7 + 0.6*noise3(vWorld*2.3 + vec3(0.0, uTime*0.25, 0.0));
        // (interpolation can overshoot the rim: pow of a negative number is NaN)
        float a = soft * pow(max(1.0 - vAlong, 0.0), 1.7) * smoothstep(0.0, 0.03, vAlong) * motes;
        gl_FragColor = vec4(uColor * a * uStrength * (1.0 - fogAmount(${fogScale.toFixed(3)})), 1.0);
      }
    `,
  });
}

export function createHotel(shared: Shared): Part {
  const r = rng(3812);
  const b = new Builder();
  const panes: Pane[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = v3(0, 1, 0);

  const strut = (from: THREE.Vector3, to: THREE.Vector3, radius: number, kind = 2) => {
    const length = from.distanceTo(to);
    const g = new THREE.CylinderGeometry(radius, radius, length, kind === 1 ? 14 : 6, 1, true);
    q.setFromUnitVectors(up, to.clone().sub(from).normalize());
    m.compose(from.clone().add(to).multiplyScalar(0.5), q, v3(1, 1, 1));
    b.add(g, m, kind);
  };

  const stilts = (cx: number, y: number, cz: number, spreadX: number, spreadZ: number) => {
    const feet: THREE.Vector3[] = [];
    const tops: THREE.Vector3[] = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const top = v3(cx + sx * spreadX * 0.75, y, cz + sz * spreadZ * 0.75);
      const x = cx + sx * spreadX, z = cz + sz * spreadZ;
      const foot = v3(x, terrainHeight(x, z) - 0.5, z);
      strut(top, foot, 0.11);
      tops.push(top);
      feet.push(foot);
    }
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      strut(tops[i].clone().lerp(feet[i], 0.15), tops[j].clone().lerp(feet[j], 0.75), 0.045);
      strut(tops[j].clone().lerp(feet[j], 0.15), tops[i].clone().lerp(feet[i], 0.75), 0.045);
    }
  };

  const ringOfPanes = (centre: THREE.Vector3, radius: number, elevation: number, count: number, size: number, arc = 1.45) => {
    for (let i = 0; i < count; i++) {
      const phi = (count === 1 ? 0 : (i / (count - 1)) * 2 - 1) * arc;
      const n = v3(Math.sin(phi) * Math.cos(elevation), Math.sin(elevation), Math.cos(phi) * Math.cos(elevation));
      panes.push({ p: centre.clone().addScaledVector(n, radius * 1.012), n, r: size, style: 0 });
    }
  };

  const dome = (x: number, y: number, z: number, radius: number, legs = true) => {
    const c = v3(x, y, z);
    b.add(new THREE.SphereGeometry(radius, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2), m.makeTranslation(x, y, z), 0);
    b.add(new THREE.CylinderGeometry(radius, radius * 0.92, radius * 0.36, 36), m.makeTranslation(x, y - radius * 0.18, z), 0);
    b.add(new THREE.TorusGeometry(radius * 1.04, radius * 0.045, 6, 48).rotateX(Math.PI / 2), m.makeTranslation(x, y, z), 2);
    b.add(new THREE.CylinderGeometry(radius * 0.14, radius * 0.2, radius * 0.22, 14), m.makeTranslation(x, y + radius, z), 2);
    ringOfPanes(c, radius, 0.2, Math.round(radius * 4.2), radius * 0.062);
    ringOfPanes(c, radius, 0.62, Math.round(radius * 2.0), radius * 0.052, 1.0);
    ringOfPanes(c.clone().setY(y - radius * 0.19), radius * 0.965, 0, Math.round(radius * 3.0), radius * 0.042, 1.25);
    if (legs) stilts(x, y - radius * 0.3, z, radius * 0.85, radius * 0.7);
  };

  const capsule = (x: number, y: number, z: number, radius: number, length: number, yaw: number, big = 0) => {
    q.setFromAxisAngle(up, yaw);
    const axis = v3(1, 0, 0).applyQuaternion(q);
    const front = v3(0, 0, 1).applyQuaternion(q);
    m.compose(v3(x, y, z), q, v3(1, 1, 1));
    b.add(new THREE.CapsuleGeometry(radius, length, 8, 22).rotateZ(Math.PI / 2), m, 0);
    for (let k = -1; k <= 1; k++) {
      const ring = new THREE.TorusGeometry(radius * 1.015, radius * 0.035, 5, 32).rotateY(Math.PI / 2).translate((k * length) / 2, 0, 0);
      b.add(ring, m, 2);
    }
    const centre = v3(x, y, z);
    if (big) {
      const p = centre.clone().addScaledVector(front, radius * 1.02);
      panes.push({ p, n: front.clone(), r: radius * 0.55, style: big });
      // clear of the hull ribs
      for (const s of [-0.34, 0.34]) {
        panes.push({ p: p.clone().addScaledVector(axis, s * length).addScaledVector(front, -0.005), n: front.clone(), r: radius * 0.17, style: 0 });
      }
    } else {
      for (let i = 0; i < 4; i++) {
        const s = ((i + 0.5) / 4 - 0.5) * length;
        panes.push({ p: centre.clone().addScaledVector(axis, s).addScaledVector(front, radius * 1.015), n: front.clone(), r: radius * 0.17, style: 0 });
      }
    }
    stilts(x, y - radius * 0.7, z, length * 0.45, radius * 0.7);
  };

  const corridor = (from: THREE.Vector3, to: THREE.Vector3) => {
    strut(from, to, 0.3, 1);
    const length = from.distanceTo(to);
    const dir = to.clone().sub(from).normalize();
    const front = v3(0, 0, 1).addScaledVector(dir, -dir.z).normalize();
    for (let d = 0.35; d < length; d += 0.55) {
      const p = from.clone().addScaledVector(dir, d);
      p.y += 0.12;
      panes.push({ p: p.addScaledVector(front, 0.31), n: front.clone(), r: 0.035, style: 3 });
    }
    for (let d = 1.4; d < length - 0.8; d += 1.6) {
      const ring = new THREE.TorusGeometry(0.33, 0.035, 5, 20);
      q.setFromUnitVectors(v3(0, 0, 1), dir);
      m.compose(from.clone().addScaledVector(dir, d), q, v3(1, 1, 1));
      b.add(ring, m, 2);
    }
  };

  // --- the cluster -----------------------------------------------------------
  dome(-5.2, 1.5, -39, 3.1);
  capsule(2.3, 1.7, -35, 1.15, 3.0, -0.12, 2);
  capsule(-11.0, 0.35, -34.5, 0.9, 2.4, 0.45);
  capsule(8.6, 0.55, -40, 1.05, 2.8, -0.35, 1);
  dome(-13.5, 0.4, -48, 2.1);
  dome(12.5, 2.3, -51, 1.9);

  // the tall wing with the beacon
  const tx = 0.6, tz = -45;
  strut(v3(tx, terrainHeight(tx, tz) - 0.5, tz), v3(tx, 7.6, tz), 0.42, 0);
  for (const [y, radius] of [[3.3, 1.75], [6.6, 1.2]] as const) {
    b.add(new THREE.SphereGeometry(radius, 30, 18).scale(1, 0.72, 1), m.makeTranslation(tx, y, tz), 0);
    b.add(new THREE.TorusGeometry(radius * 1.08, 0.07, 5, 44).rotateX(Math.PI / 2), m.makeTranslation(tx, y - 0.05, tz), 2);
    ringOfPanes(v3(tx, y + 0.08, tz), radius, 0.04, Math.round(radius * 6), radius * 0.085);
    ringOfPanes(v3(tx, y + 0.08, tz), radius * 0.93, 0.34, Math.round(radius * 3), radius * 0.055, 0.9);
  }
  strut(v3(tx, 7.4, tz), v3(tx, 10.2, tz), 0.07);
  strut(v3(tx - 0.5, 8.6, tz), v3(tx + 0.5, 8.6, tz), 0.035);
  const beacon = v3(tx, 10.35, tz);
  stilts(tx, 1.0, tz, 1.7, 1.2);

  corridor(v3(-10.0, 0.45, -35.0), v3(-7.4, 1.1, -38.2));
  corridor(v3(-2.4, 1.6, -38.4), v3(0.8, 1.7, -35.4));
  corridor(v3(3.9, 1.6, -35.2), v3(7.3, 0.7, -39.4));
  corridor(v3(-2.6, 2.3, -40.4), v3(0.0, 3.2, -44.4));
  corridor(v3(2.0, 3.2, -45.3), v3(11.0, 2.4, -50.6));
  corridor(v3(-7.8, 0.9, -40.6), v3(-12.2, 0.5, -47));

  const geometry = b.build();
  // the windows light the hull around them
  {
    const p = geometry.attributes.position;
    const warm = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let sum = 0;
      for (const pane of panes) {
        const dx = pane.p.x - x, dy = pane.p.y - y, dz = pane.p.z - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const reach = 0.02 + pane.r * pane.r * 5;
        if (d2 < reach * 5) sum += Math.exp(-d2 / reach) * (pane.style === 3 ? 0.35 : 0.7);
      }
      warm[i] = Math.min(sum, 1.3);
    }
    geometry.setAttribute("aWarm", new THREE.BufferAttribute(warm, 1));
  }

  const solid = mesh(
    geometry,
    oceanMaterial(shared, {
      vertex: /* glsl */ `
        attribute vec4 aData;
        attribute float aWarm;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec2 vKindWarm;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vNormal = normal;
          vKindWarm = vec2(aData.x, aWarm);
          vec4 mvPosition = viewMatrix * world;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec2 vKindWarm;
        void main() {
          vec3 n = normalize(vNormal);
          vec3 v = normalize(cameraPosition - vWorld);
          float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 2.5);
          float kind = vKindWarm.x;
          // brass ribs, the same as in our own cabin
          float seam = smoothstep(0.90, 1.0, abs(sin(vWorld.x*4.2))) * step(kind, 0.5);
          vec3 col = vec3(0.0016, 0.0048, 0.0085) + vec3(0.003, 0.018, 0.030) * max(n.y, 0.0) * (1.0 - 0.5*uDark);
          col += vec3(0.003, 0.012, 0.018) * seam * 0.5;
          col += vec3(0.008, 0.055, 0.085) * fres * (1.0 - 0.35*uDark) * (1.0 - 0.5*uPresence);
          col += vec3(1.0, 0.45, 0.16) * vKindWarm.y * 0.10 * (1.0 - 0.45*uPresence);
          if (kind > 0.5 && kind < 1.5) {
            col += vec3(1.0, 0.55, 0.22) * 0.016 + vec3(0.02, 0.10, 0.14) * fres;
          }
          float f = fogAmount(0.47);
          col = mix(col, waterColor(-v), f);
          col += vec3(1.0, 0.5, 0.18) * vKindWarm.y * 0.05 * (1.0 - f) * (1.0 - 0.45*uPresence);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );

  /* windows */
  const count = panes.length;
  const pos = new Float32Array(count * 4);
  const nrm = new Float32Array(count * 3);
  const info = new Float32Array(count * 2);
  panes.forEach((pane, i) => {
    pos.set([pane.p.x, pane.p.y, pane.p.z, pane.r], i * 4);
    nrm.set([pane.n.x, pane.n.y, pane.n.z], i * 3);
    info.set([pane.style, r()], i * 2);
  });
  const windows = mesh(
    quadInstances(count, { iPos: [pos, 4], iNormal: [nrm, 3], iInfo: [info, 2] }),
    oceanMaterial(shared, {
      blend: "add",
      vertex: /* glsl */ `
        attribute vec4 iPos;
        attribute vec3 iNormal;
        attribute vec2 iInfo;
        varying vec2 vUv;
        varying vec4 vInfo; // style, seed, halo, level
        void main() {
          vec3 n = normalize(iNormal);
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), n));
          vec3 top = cross(n, right);
          float big = step(0.5, iInfo.x) * step(iInfo.x, 2.5);
          // the quad is larger than the pane to leave room for its glow
          float grow = 3.6;
          vec3 world = iPos.xyz + (right*position.x + top*position.y) * iPos.w * 2.0 * grow + n*0.03;
          vUv = position.xy * 2.0 * grow;
          // now and then someone switches a light
          float slot = floor(uTime*0.11 + iInfo.y*37.0);
          float on = iInfo.x > 0.5 ? 1.0 : step(0.14, hash12(vec2(slot, iInfo.y*91.0)));
          float level = on * (0.65 + 0.7*hash11(iInfo.y*13.0)) * (1.0 - 0.45*uPresence);
          vInfo = vec4(iInfo.x, iInfo.y, big, level);
          vec4 mvPosition = viewMatrix * vec4(world, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vInfo;
        void main() {
          float r = length(vUv);
          float style = vInfo.x;
          vec3 warm = mix(vec3(1.0, 0.50, 0.17), vec3(1.0, 0.72, 0.42), vInfo.y);
          float glass = smoothstep(1.0, 0.86, r);
          float room = 0.62 + 0.38*smoothstep(-0.9, 0.8, vUv.y);
          if (style > 0.5 && style < 2.5) {
            // mullions, curtains and a lamp
            float frame = max(smoothstep(0.055, 0.035, abs(vUv.x)), smoothstep(0.055, 0.035, abs(vUv.y)));
            room = 0.40 + 0.5*smoothstep(-1.0, 0.6, vUv.y) - 0.25*smoothstep(0.55, 0.95, abs(vUv.x));
            room += 0.9*smoothstep(0.22, 0.05, length(vUv - vec2(-0.45, 0.12)));
            room *= 1.0 - 0.85*frame;
            if (style > 1.5) {
              // somebody is standing at their window, looking over at yours
              float lean = sin(uTime*0.21)*0.04;
              vec2 g = vUv - vec2(0.28 + lean, 0.0);
              float head = smoothstep(0.19, 0.15, length((g - vec2(lean, -0.05))*vec2(1.15, 1.0)));
              float body = smoothstep(0.42, 0.36, length((g - vec2(0.0, -0.72))*vec2(1.0, 0.82)));
              room *= 1.0 - 0.92*max(head, body);
            }
          }
          float rim = smoothstep(0.10, 0.0, abs(r - 1.12)) * vInfo.z * 0.22;
          float halo = exp(-r*r*0.42) * smoothstep(3.6, 2.0, r) * (style > 2.5 ? 0.05 : 0.11);
          float strength = style > 2.5 ? 1.1 : mix(2.3, 1.7, vInfo.z);
          vec3 col = warm * glass * room * strength * vInfo.w;
          col += vec3(1.0, 0.62, 0.3) * rim * vInfo.w;
          col *= 1.0 - fogAmount(0.40);
          col += warm * halo * vInfo.w * (1.0 - glass) * (1.0 - fogAmount(0.33)) * (1.0 + 0.4*uDark);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
    -35,
  );

  /* beacon and obstruction lamps */
  const lamps = [
    [beacon.x, beacon.y, beacon.z, 0, 1],
    [-5.2, 4.85, -39, 1, 0.5],
    [12.5, 4.45, -51, 2, 0.45],
    [-13.5, 2.75, -48, 3, 0.45],
    [-11.0, 1.4, -34.5, 4, 0.35],
    [8.6, 1.75, -40, 5, 0.35],
  ];
  const lampPos = new Float32Array(lamps.length * 3);
  const lampInfo = new Float32Array(lamps.length * 2);
  lamps.forEach(([x, y, z, kind, size], i) => {
    lampPos.set([x, y, z], i * 3);
    lampInfo.set([kind, size], i * 2);
  });
  const blinkers = mesh(
    quadInstances(lamps.length, { iPos: [lampPos, 3], iInfo: [lampInfo, 2] }),
    oceanMaterial(shared, {
      blend: "add",
      vertex: /* glsl */ `
        attribute vec3 iPos;
        attribute vec2 iInfo;
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float phase = fract(uTime/2.6 + iInfo.x*0.37);
          float flash = iInfo.x < 0.5
            ? smoothstep(0.0, 0.03, phase) * exp(-max(phase - 0.08, 0.0)*11.0)
            : 0.22 + 0.5*pow(max(0.5 + 0.5*sin(uTime*1.3 + iInfo.x*2.0), 0.0), 3.0);
          vec4 mvPosition = viewMatrix * vec4(iPos, 1.0);
          mvPosition.xy += position.xy * iInfo.y * (iInfo.x < 0.5 ? 2.6 : 1.1);
          gl_Position = projectionMatrix * mvPosition;
          vUv = position.xy*2.0;
          vec3 c = iInfo.x < 0.5 ? vec3(1.0, 0.09, 0.05) : (mod(iInfo.x, 2.0) < 0.5 ? vec3(0.2, 1.0, 0.55) : vec3(1.0, 0.25, 0.12));
          vColor = c * flash;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float r2 = dot(vUv, vUv);
          if (r2 > 1.0) discard;
          float a = smoothstep(0.02, 0.0, r2)*7.0 + exp(-r2*14.0)*0.8 + exp(-r2*3.5)*0.10*(1.0 - r2);
          gl_FragColor = vec4(vColor * a * (1.0 - fogAmount(0.34)), 1.0);
        }
      `,
    }),
    -33,
  );

  /* floodlights under the rooms, pointing down into the silt */
  const flood = beamMaterial(shared, new THREE.Color(0.55, 0.78, 0.85), { value: 0.075 }, 0.4);
  const cones = [[2.3, 0.6, -34.6, 2.9], [-5.2, 0.55, -36.6, 3.6], [8.6, -0.45, -39.6, 2.6], [-11, -0.5, -34.2, 2.0]].map(
    ([x, y, z, len]) => new THREE.ConeGeometry(len * 0.42, len, 20, 1, true).translate(x, y - len / 2, z),
  );
  const floods = mesh(mergeGeometries(cones), flood, -32);
  cones.forEach((c) => c.dispose());

  return { objects: [solid, windows, blinkers, floods] };
}
