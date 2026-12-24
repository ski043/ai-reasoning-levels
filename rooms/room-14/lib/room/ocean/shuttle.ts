/*
 * The hotel's little brass submersible: it crosses the middle distance now and
 * then, sweeping its headlamp through the snow and leaving bubbles behind.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  Builder, mesh, oceanMaterial, quadInstances, rng,
  type Part, type Shared,
} from "./common";
import { beamMaterial } from "./hotel";

const PERIOD = 47;
const CROSSING = 31;
/** the first crossing begins this many seconds after the room is opened */
const FIRST = 7;

const HULL = 0, BRASS = 1, PANE = 2;

function hullGeometry() {
  const b = new Builder();
  const m = new THREE.Matrix4();
  b.add(new THREE.CapsuleGeometry(0.46, 0.9, 8, 24).rotateZ(Math.PI / 2), null, HULL);
  for (const x of [-0.45, 0.05, 0.45]) {
    b.add(new THREE.TorusGeometry(0.466, 0.024, 6, 36).rotateY(Math.PI / 2), m.makeTranslation(x, 0, 0), BRASS);
  }
  // the big round window at the bow, a little sibling of ours
  b.add(new THREE.SphereGeometry(0.3, 24, 14).scale(0.55, 1, 1), m.makeTranslation(0.82, 0.02, 0), PANE);
  b.add(new THREE.TorusGeometry(0.3, 0.038, 8, 32).rotateY(Math.PI / 2), m.makeTranslation(0.83, 0.02, 0), BRASS);
  for (const x of [-0.18, 0.24]) {
    for (const side of [-1, 1]) {
      b.add(new THREE.CircleGeometry(0.085, 18), m.makeRotationY(side > 0 ? 0 : Math.PI).setPosition(x, 0.06, side * 0.467), PANE, 0.3);
      b.add(new THREE.TorusGeometry(0.092, 0.018, 6, 20), m.makeTranslation(x, 0.06, side * 0.462), BRASS);
    }
  }
  b.add(new THREE.CylinderGeometry(0.17, 0.22, 0.2, 18), m.makeTranslation(-0.05, 0.5, 0), HULL);
  b.add(new THREE.TorusGeometry(0.17, 0.02, 6, 24).rotateX(Math.PI / 2), m.makeTranslation(-0.05, 0.6, 0), BRASS);
  b.add(new THREE.BoxGeometry(0.3, 0.3, 0.035), m.makeTranslation(-0.86, 0.3, 0), HULL);
  b.add(new THREE.BoxGeometry(0.26, 0.035, 0.95), m.makeTranslation(-0.86, 0, 0), HULL);
  b.add(new THREE.TorusGeometry(0.24, 0.045, 8, 28).rotateY(Math.PI / 2), m.makeTranslation(-1.05, 0, 0), BRASS);
  for (const side of [-1, 1]) {
    b.add(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 8).rotateZ(Math.PI / 2), m.makeTranslation(0.05, -0.6, side * 0.33), BRASS);
    for (const x of [-0.35, 0.4]) {
      b.add(new THREE.CylinderGeometry(0.022, 0.022, 0.3, 6), m.makeTranslation(x, -0.47, side * 0.3), HULL);
    }
  }
  return b.build();
}

export function createShuttle(shared: Shared): Part {
  const sub = new THREE.Group();
  const power = { value: 1 };
  const own = { uPower: power };

  sub.add(
    mesh(
      hullGeometry(),
      oceanMaterial(shared, {
        uniforms: own,
        vertex: /* glsl */ `
          attribute vec4 aData;
          varying vec3 vWorld;
          varying vec3 vNormal;
          varying vec3 vLocal;
          varying vec2 vData;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vWorld = world.xyz;
            vNormal = mat3(modelMatrix) * normal;
            vLocal = position;
            vData = aData.xy;
            vec4 mvPosition = viewMatrix * world;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }
        `,
        fragment: /* glsl */ `
          uniform float uPower;
          varying vec3 vWorld;
          varying vec3 vNormal;
          varying vec3 vLocal;
          varying vec2 vData;
          void main() {
            vec3 n = normalize(vNormal);
            vec3 v = normalize(cameraPosition - vWorld);
            float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 2.4);
            float kind = vData.x;
            vec3 col;
            vec3 glow = vec3(0.0);
            vec3 light = vec3(0.04, 0.13, 0.21) * (0.4 + 0.6*max(n.y, 0.0)) * (1.0 - 0.5*uDark)
              + vec3(1.0, 0.62, 0.3) * max(-n.y, 0.0) * 0.14 * uPower;
            if (kind < 0.5) {
              col = vec3(0.30, 0.20, 0.07) * light;
            } else if (kind < 1.5) {
              col = vec3(0.6, 0.38, 0.14) * light * 1.7;
              vec3 h = normalize(v + vec3(0.2, 0.9, 0.3));
              col += vec3(0.20, 0.14, 0.05) * pow(max(dot(n, h), 0.0), 20.0);
            } else {
              col = vec3(0.01, 0.02, 0.03);
              float inside = 0.55 + 0.45*smoothstep(-0.2, 0.25, vLocal.y);
              // the pilot, seen through the bow glass
              float pilot = vData.y < 0.1 ? smoothstep(0.11, 0.08, length(vec2(vLocal.z, vLocal.y + 0.05))) : 0.0;
              // window bars, like ours
              float bars = 1.0;
              if (vData.y < 0.1) bars = smoothstep(0.012, 0.022, abs(vLocal.z)) * smoothstep(0.012, 0.022, abs(vLocal.y - 0.02));
              glow = vec3(1.0, 0.6, 0.25) * inside * (1.0 - 0.8*pilot) * bars * 1.0 * uPower;
            }
            col += vec3(0.008, 0.055, 0.09) * fres;
            col = mix(col, waterColor(-v), fogAmount(0.72));
            col += glow * (1.0 - fogAmount(0.45));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    ),
  );

  const beamStrength = { value: 0.3 };
  const cone = new THREE.ConeGeometry(1.75, 9, 28, 1, true).translate(0, -4.5, 0).rotateZ(Math.PI / 2 - 0.11);
  const spill = new THREE.ConeGeometry(0.55, 6, 20, 1, true).translate(0, -3, 0).rotateZ(Math.PI / 2 - 0.11);
  const beams = mergeGeometries([cone, spill]).translate(1.0, -0.18, 0);
  cone.dispose();
  spill.dispose();
  sub.add(mesh(beams, beamMaterial(shared, new THREE.Color(0.6, 0.82, 0.95), beamStrength, 0.55), -15));

  /* lamps: headlight, red to port, green to starboard, a white strobe */
  const lampPos = new Float32Array([1.04, -0.2, 0, 0.1, 0.0, -0.56, 0.1, 0.0, 0.56, -0.05, 0.64, 0]);
  const lampInfo = new Float32Array([0, 1.5, 1, 0.55, 2, 0.55, 3, 0.4]);
  sub.add(
    mesh(
      quadInstances(4, { iPos: [lampPos, 3], iInfo: [lampInfo, 2] }),
      oceanMaterial(shared, {
        blend: "add",
        uniforms: own,
        vertex: /* glsl */ `
          attribute vec3 iPos;
          attribute vec2 iInfo;
          uniform float uPower;
          varying vec2 vUv;
          varying vec3 vColor;
          void main() {
            vec3 world = (modelMatrix * vec4(iPos, 1.0)).xyz;
            vec3 forward = normalize((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
            vec4 mvPosition = viewMatrix * vec4(world, 1.0);
            mvPosition.xy += position.xy * iInfo.y;
            gl_Position = projectionMatrix * mvPosition;
            vUv = position.xy*2.0;
            float facing = max(dot(forward, normalize(cameraPosition - world)), 0.0);
            vec3 c = vec3(0.8, 0.94, 1.0) * (0.55 + 0.9*facing*facing);
            if (iInfo.x > 0.5) c = vec3(1.0, 0.07, 0.05) * 1.4;
            if (iInfo.x > 1.5) c = vec3(0.1, 1.0, 0.45) * 1.1;
            if (iInfo.x > 2.5) c = vec3(1.0) * step(0.93, fract(uTime*0.8)) * 2.2;
            vColor = c * uPower;
            #include <fog_vertex>
          }
        `,
        fragment: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vColor;
          void main() {
            float r2 = dot(vUv, vUv);
            if (r2 > 1.0) discard;
            float a = exp(-r2*70.0)*1.7 + exp(-r2*8.0)*0.13*(1.0 - r2);
            gl_FragColor = vec4(vColor * a * (1.0 - fogAmount(0.45)), 1.0);
          }
        `,
      }),
      -14,
    ),
  );

  /* bubbles, left where the propeller shed them */
  const COUNT = 90;
  const bubbleData = new Float32Array(COUNT * 4).fill(-1000);
  const bubbleGeometry = quadInstances(COUNT, { iBorn: [bubbleData, 4] });
  const born = bubbleGeometry.getAttribute("iBorn") as THREE.InstancedBufferAttribute;
  born.setUsage(THREE.DynamicDrawUsage);
  const bubbles = mesh(
    bubbleGeometry,
    oceanMaterial(shared, {
      blend: "add",
      vertex: /* glsl */ `
        attribute vec4 iBorn;
        varying vec2 vUv;
        varying float vLevel;
        void main() {
          float age = uTime - iBorn.w;
          vUv = position.xy*2.0;
          vLevel = 0.0;
          if (age < 0.0 || age > 7.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float seed = fract(iBorn.w*13.37);
          vec3 p = iBorn.xyz;
          p.y += age*(0.16 + seed*0.22);
          p.x += sin(age*3.0 + seed*30.0)*0.06 + (seed - 0.5)*age*0.08;
          p.z += cos(age*2.6 + seed*50.0)*0.06;
          float dim;
          vec4 mvPosition = billboard(p, (0.022 + 0.070*seed*seed*seed)*(1.0 + age*0.12), dim);
          gl_Position = projectionMatrix * mvPosition;
          vLevel = dim * (1.0 - smoothstep(3.5, 7.0, age)) * smoothstep(0.0, 0.2, age) * (1.0 - uPresence);
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        varying vec2 vUv;
        varying float vLevel;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float rim = smoothstep(0.55, 0.82, r)*smoothstep(1.0, 0.85, r);
          float glint = smoothstep(0.25, 0.0, length(vUv - vec2(-0.3, 0.35)));
          vec3 col = vec3(0.35, 0.65, 0.8) * (rim*0.34 + glint*0.6 + 0.03);
          gl_FragColor = vec4(col * vLevel * (1.0 - fogAmount(0.6)), 1.0);
        }
      `,
    }),
    -13,
  );

  sub.visible = false;
  let next = 0;
  let due = 0;
  const forward = new THREE.Vector3();
  const tail = new THREE.Vector3();
  const chance = rng(47);

  return {
    objects: [sub, bubbles],
    update(dt, elapsed, state) {
      const since = elapsed - FIRST;
      const lap = Math.floor(since / PERIOD);
      const u = (since - lap * PERIOD) / CROSSING;
      const p = state.presence;
      const q = p * p * (3 - 2 * p);
      const active = since >= 0 && u <= 1 && q < 0.995;
      sub.visible = active;
      power.value = 1 - Math.min(1, p * 1.5);
      beamStrength.value = (0.14 + 0.05 * state.dark) * power.value;
      if (!active) {
        shared.uBeam.value = 0;
        return;
      }
      const dir = lap % 2 === 0 ? 1 : -1;
      const variant = lap % 3;
      const far = Math.pow(Math.abs(u * 2 - 1), 6); // 1 at either end of the run
      sub.position.set(
        dir * (-25 + 50 * u),
        3.1 + Math.sin(u * 4.2 + variant) * 0.55 + variant * 0.45 + q * 4,
        -19.5 + Math.sin(u * Math.PI) * 3.6 - variant * 0.8 - far * 30 - q * 40,
      );
      // heading follows the curve of the path
      const slopeZ = (Math.cos(u * Math.PI) * Math.PI * 3.6) / 46;
      const yaw = dir > 0 ? -Math.atan(slopeZ) : Math.PI + Math.atan(slopeZ);
      sub.rotation.set(0, yaw - dir * 0.16, Math.cos(u * 4.2 + variant) * 0.05 * dir, "YZX");
      sub.updateMatrix();
      forward.set(1, -0.11, 0).normalize().applyQuaternion(sub.quaternion);
      shared.uBeamDir.value.copy(forward);
      shared.uBeamPos.value.set(1.0, -0.18, 0).applyMatrix4(sub.matrix);
      shared.uBeam.value = power.value;

      due -= dt;
      if (due <= 0 && power.value > 0.5) {
        // the propeller sheds them in ragged clumps
        due = 0.02 + 0.22 * chance() * chance();
        tail.set(-1.2 - chance() * 0.25, (chance() - 0.5) * 0.3, (chance() - 0.5) * 0.3).applyMatrix4(sub.matrix);
        bubbleData[next * 4] = tail.x;
        bubbleData[next * 4 + 1] = tail.y;
        bubbleData[next * 4 + 2] = tail.z;
        bubbleData[next * 4 + 3] = shared.uTime.value;
        next = (next + 1) % COUNT;
        born.needsUpdate = true;
      }
    },
  };
}
