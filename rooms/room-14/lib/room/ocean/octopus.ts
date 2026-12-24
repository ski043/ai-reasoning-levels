/*
 * A dumbo octopus: ear fins, big eyes and a webbed skirt that opens and closes
 * as it swims. Now and then it drifts up to the glass to look in, and unlike
 * everything else it comes over when somebody knocks.
 */
import * as THREE from "three";
import { Builder, mesh, oceanMaterial, type Part, type Shared } from "./common";

/* kinds written into aData.x */
const MANTLE = 0, WEB = 1, FIN = 2, EYE = 3;

/** half width of the mantle at its height, from the skirt up to the crown */
const PROFILE: [number, number][] = [
  [0.132, -0.005], [0.15, 0.045], [0.162, 0.1], [0.158, 0.165], [0.136, 0.222], [0.09, 0.262], [0.04, 0.277], [0.001, 0.281],
];

function octopusGeometry() {
  const b = new Builder();

  const outline = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(18);
  const lathe = new THREE.LatheGeometry(outline, 36);
  {
    const p = lathe.attributes.position;
    const n = lathe.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      b.vertex(p.getX(i), p.getY(i), p.getZ(i) * 0.9, n.getX(i), n.getY(i), n.getZ(i), MANTLE, p.getY(i) / 0.28);
    }
    const index = lathe.index!;
    for (let i = 0; i < index.count; i += 3) b.tri(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    lathe.dispose();
  }

  /** a sheet of (u, v) parameters that the vertex shader bends into shape */
  const sheet = (nu: number, nv: number, kind: number, map: (u: number, v: number) => [number, number, number]) => {
    const start = b.count;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const [x, y, z] = map(i / nu, j / nv);
        b.vertex(x, y, z, 0, 0, 1, kind);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = start + j * (nu + 1) + i;
        const c = a + nu + 1;
        b.tri(a, c, a + 1);
        b.tri(a + 1, c, c + 1);
      }
    }
  };
  sheet(128, 14, WEB, (a, u) => [a, u, 0]);
  for (const side of [-1, 1]) sheet(14, 6, FIN, (u, v) => [u, v * 2 - 1, side]);

  const centre = new THREE.Vector3();
  for (const side of [-1, 1]) {
    centre.set(side * 0.078, 0.092, 0.122);
    b.add(new THREE.SphereGeometry(0.043, 16, 12).translate(centre.x, centre.y, centre.z), null, EYE, 0, 0, centre);
  }
  return b.build();
}

export function createOctopus(shared: Shared): Part {
  const own = {
    uPulse: { value: 0 },
    uFin: { value: 0 },
    uBlink: { value: 1 },
    uFlash: { value: 0 },
  };

  const material = oceanMaterial(shared, {
    side: THREE.DoubleSide,
    uniforms: own,
    vertex: /* glsl */ `
      attribute vec4 aData;
      attribute vec3 aAux;
      uniform float uPulse;
      uniform float uFin;
      uniform float uBlink;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      varying vec3 vAux;
      varying vec2 vUv;
      flat varying float vKind;

      /* the skirt: a = around (eight arms), u = from the body to the tip */
      vec3 web(float a, float u) {
        float c = uPulse;
        float arm = max(0.5 + 0.5*cos(a*TAU*8.0), 0.0);
        float point = pow(arm, 9.0);
        float reach = 0.34*(0.72 + 0.28*arm*arm) + point*0.072;
        float theta = mix(0.98, 0.58, c);
        float curl = mix(1.05, -1.25, c) + sin(a*TAU*3.0 + uTime*1.1)*0.45;
        curl = abs(curl) < 0.05 ? 0.05 : curl;
        float end = theta + curl * u * reach / 0.30;
        float r = 0.131 + 0.30*(cos(theta) - cos(end))/curl;
        float y = -0.30*(sin(end) - sin(theta))/curl;
        r += 0.024*pow(arm, 5.0)*(1.0 - 0.6*u)*smoothstep(0.0, 0.22, u) - 0.040*(1.0 - arm)*sin(3.14159*u)*(0.3 + c);
        r = max(r, 0.015);
        // the very ends of the arms flick upwards
        y += point * smoothstep(0.66, 1.0, u) * u * (0.042 + 0.022*sin(uTime*1.7 + a*TAU*5.0));
        float ang = a*TAU + sin(uTime*0.8 + a*TAU*2.0)*0.10*u*u;
        return vec3(sin(ang)*r, y, cos(ang)*r*0.9);
      }

      void main() {
        float kind = floor(aData.x + 0.5);
        vKind = kind;
        vec3 p = position;
        vec3 n = normal;
        vUv = position.xy;
        if (kind == ${WEB}.0) {
          float a = position.x, u = position.y;
          p = web(a, u);
          vec3 da = web(a + 0.004, u) - web(a - 0.004, u);
          vec3 du = web(a, min(u + 0.02, 1.0)) - web(a, max(u - 0.02, 0.0));
          n = normalize(cross(du, da));
        } else if (kind == ${FIN}.0) {
          float u = position.x, v = position.y, side = position.z;
          float lift = 0.20 + 0.52*sin(uFin);
          float ang = lift + sin(uFin - u*2.0)*0.34*u;
          vec3 along = vec3(side*cos(ang), sin(ang), 0.0);
          vec3 across = vec3(-side*sin(ang), cos(ang), 0.0);
          float w = 0.060*pow(max(sin(3.14159*(0.14 + 0.83*u)), 0.0), 0.48);
          p = vec3(side*0.122, 0.182, -0.012) + along*u*0.160 + across*v*w;
          p.z -= 0.035*u*u - 0.012*(1.0 - v*v);
          n = normalize(vec3(-0.2*side*u, 0.1*v, 1.0));
          vUv = vec2(u, v);
        } else if (kind == ${EYE}.0) {
          p.y = aAux.y + (p.y - aAux.y)*uBlink;
        } else {
          // the mantle breathes against the beat of the skirt
          p.xz *= 1.0 + 0.07*(uPulse - 0.4);
          p.y *= 1.0 - 0.05*(uPulse - 0.4);
        }
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vNormal = mat3(modelMatrix) * n;
        vLocal = kind == ${EYE}.0 ? position : p;
        vAux = aAux;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      uniform float uFlash;
      uniform float uBlink;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      varying vec3 vAux;
      varying vec2 vUv;
      flat varying float vKind;
      void main() {
        float kind = vKind;
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormal);
        bool inside = dot(n, v) < 0.0;
        if (inside) n = -n;
        if (vKind != ${EYE}.0) {
          // pebbled, wet skin
          vec3 g = vLocal*62.0;
          n = normalize(n + 0.22*(vec3(noise3(g), noise3(g + 19.0), noise3(g + 37.0)) - 0.5));
        }
        float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 2.0);
        float up = n.y*0.5 + 0.5;
        float freckle = smoothstep(0.68, 0.86, noise3(vLocal*105.0));
        float blotch = noise3(vLocal*24.0 + 7.0);
        float power = mix(0.30, 1.0, uDark) * (1.0 - 0.9*uPresence) + uFlash*0.7;

        // crimson at the crown, warmer and paler towards the arms
        vec3 albedo = mix(vec3(0.46, 0.165, 0.160), vec3(0.30, 0.070, 0.125), smoothstep(0.03, 0.27, vLocal.y));
        vec3 glow = vec3(0.0);
        if (kind == ${WEB}.0) {
          float u = vUv.y;
          float around = max(0.5 + 0.5*cos(vUv.x*TAU*8.0), 0.0);
          float arm = pow(around, 5.0);
          albedo = mix(vec3(0.40, 0.125, 0.150), vec3(0.60, 0.25, 0.235), u);
          albedo *= 0.74 + 0.20*around + 0.28*arm;
          // fine folds in the membrane, and shade where it leaves the body
          albedo *= 1.0 - 0.16*pow(abs(sin(vUv.x*TAU*28.0)), 8.0) * u * (1.0 - arm);
          albedo *= 0.55 + 0.45*smoothstep(0.0, 0.30, u);
          if (inside) {
            // darker underneath, with two rows of pale suckers along every arm
            albedo *= vec3(0.60, 0.30, 0.44);
            float across = (fract(vUv.x*8.0 + 0.5) - 0.5)*8.0;
            vec2 s = vec2(abs(across) - 0.55, fract(u*13.0) - 0.5);
            float sucker = smoothstep(0.34, 0.18, length(s)) * step(0.14, u) * step(u, 0.9);
            albedo = mix(albedo, vec3(0.70, 0.42, 0.40), sucker*0.75);
            glow += vec3(1.0, 0.55, 0.65) * sucker * 0.10 * uDark * (1.0 - uPresence);
          }
          // a string of little lamps down every arm
          vec2 at = vec2((fract(vUv.x*8.0 + 0.5) - 0.5)*6.5, fract(u*6.0) - 0.5);
          float on = step(0.16, u) * step(u, 0.82);
          float lamp = smoothstep(0.34, 0.10, length(at)) * on;
          float halo = exp(-dot(at, at)*3.0) * on;
          float run = pow(max(0.5 + 0.5*sin(u*9.0 - uTime*2.4), 0.0), 4.0);
          glow += vec3(0.35, 0.62, 1.0) * (lamp * (0.22 + 1.5*run) + halo*run*0.18*uDark) * power;
          // light comes through the thin membrane at its hem
          glow += vec3(1.0, 0.30, 0.42) * smoothstep(0.76, 1.0, u) * (0.05 + 0.22*uDark) * (1.0 - uPresence);
        } else if (kind == ${FIN}.0) {
          float u = vUv.x;
          float ribs = 0.80 + 0.20*sin(vUv.y*13.0);
          albedo = mix(vec3(0.36, 0.095, 0.140), vec3(0.62, 0.27, 0.25), u) * ribs;
          float edge = smoothstep(0.66, 1.0, max(abs(vUv.y), u));
          glow += vec3(0.95, 0.32, 0.55) * edge * (0.05 + 0.34*uDark) * (1.0 - uPresence) + vec3(0.3, 0.5, 1.0)*edge*uFlash*0.6;
        } else {
          // where the skirt grows out of the body
          albedo *= 0.66 + 0.34*smoothstep(-0.01, 0.09, vLocal.y);
        }
        if (kind != ${EYE}.0) {
          albedo *= (1.0 - 0.24*freckle) * (0.86 + 0.28*blotch);
          // a faint warmth from inside, shaped so the body stays round in the dark
          glow += vec3(0.082, 0.018, 0.052) * uDark * (0.18 + 0.82*up*up) * (0.75 + 0.5*blotch) * (1.0 - 0.9*uPresence);
          float spark = smoothstep(0.82, 0.93, noise3(vLocal*105.0));
          glow += vec3(0.30, 0.85, 0.95) * spark * smoothstep(0.55, 0.75, noise3(vLocal*17.0 + uTime*0.35)) * 0.11 * power * uDark;
          glow += vec3(0.85, 0.34, 0.62) * fres * (0.07 + 0.38*uDark + 0.20*uFlash) * (0.55 + 0.45*up) * (1.0 - 0.85*uPresence);
          // wet skin catching what little comes from above
          vec3 halfway = normalize(vec3(-0.25, 0.90, 0.36) + v);
          glow += vec3(0.20, 0.42, 0.62) * pow(max(dot(n, halfway), 0.0), 26.0) * (0.16 + 0.10*uLamp) * (1.0 - 0.8*uPresence);
        }

        vec3 light = vec3(0.075, 0.215, 0.340) * (0.22 + 0.92*up*up) * (1.0 - 0.60*uDark);
        vec3 W = vec3(0.0, 1.85, -4.2) - vWorld;
        float wd = length(W); W /= wd;
        light += vec3(1.0, 0.66, 0.42) * uLamp * (0.14 + 0.82*max(dot(n, W), 0.0)) * 1.35 / (1.0 + 0.09*wd*wd);
        vec3 col = albedo * light;

        if (kind == ${EYE}.0) {
          // a wide dark pupil, a ring of old gold and two glints
          vec3 e = normalize(vLocal - vAux);
          float off = length(e - normalize(vec3(sign(vAux.x)*0.28, 0.06, 1.0)));
          float iris = smoothstep(0.50, 0.60, off) * smoothstep(0.86, 0.72, off);
          col = vec3(0.004, 0.006, 0.012) + vec3(0.55, 0.36, 0.12) * iris * (light*0.8 + 0.10);
          glow = vec3(1.0, 0.72, 0.30) * iris * 0.10 * uDark;
          glow += vec3(0.95, 0.98, 1.0) * smoothstep(0.24, 0.12, length(e - normalize(vec3(-0.30, 0.45, 0.84)))) * 0.95;
          glow += vec3(0.5, 0.8, 1.0) * smoothstep(0.13, 0.05, length(e - normalize(vec3(0.32, -0.24, 0.92)))) * 0.45;
          glow *= smoothstep(0.25, 0.7, uBlink);
        }
        glow += vec3(0.2, 0.9, 1.0) * tapWave(vWorld) * 0.12;
        col = mix(col, waterColor(-v), fogAmount(0.85));
        col += glow * (1.0 - fogAmount(0.55));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const body = mesh(octopusGeometry(), material);
  const SCALE = 1.08;
  body.scale.setScalar(SCALE);

  const spot = new THREE.Vector3();
  const atGlass = new THREE.Vector3(0.55, 1.2, -5.25);
  const knock = new THREE.Vector3(0, 1.5, -5.2);
  let since = 1000; // seconds since the last knock
  let curiosity = 0;
  let recoil = 0;
  let phase = 0.4;
  let lastX = 0;
  let roll = 0;

  return {
    objects: [body],
    update(dt, t, state) {
      since += dt;
      recoil *= Math.exp(-dt * 2.2);
      own.uFlash.value *= Math.exp(-dt * 0.8);
      curiosity += ((since < 7 ? 1 : 0) - curiosity) * (1 - Math.exp(-dt * (since < 7 ? 0.95 : 0.35)));

      // a lazy round in front of the window
      spot.set(
        0.95 + Math.sin(t * 0.071 + 0.6) * 1.35 + Math.sin(t * 0.19) * 0.3,
        1.0 + Math.sin(t * 0.113 + 2.0) * 0.4 + Math.sin(t * 0.31) * 0.1,
        -6.8 + Math.sin(t * 0.047 + 4.0) * 1.1,
      );
      // once a minute or so it comes right up to the pane
      const peek = Math.pow(Math.max(0, Math.sin(t * 0.1 - 1.0)), 5);
      spot.lerp(atGlass, peek);
      const near = curiosity * curiosity * (3 - 2 * curiosity);
      spot.lerp(knock, near);

      // a quick closing stroke, a long glide
      phase = (phase + dt * (0.4 + recoil * 0.9)) % 1;
      const up = phase < 0.32 ? phase / 0.32 : 1 - (phase - 0.32) / 0.68;
      const pulse = up * up * (3 - 2 * up);
      own.uPulse.value = pulse;
      own.uFin.value = (own.uFin.value + dt * (3.1 + recoil * 8 + near)) % (Math.PI * 2);
      const blink = (t + 1.3) % 6.7;
      own.uBlink.value = blink < 0.22 ? Math.max(0.06, Math.abs(blink - 0.11) / 0.11) : 1;

      const p = state.presence;
      const q = p * p * (3 - 2 * p);
      body.position.set(
        spot.x + q * 8.5,
        spot.y + pulse * 0.09 - 0.04 - q * 1.7,
        spot.z - recoil * 0.55 - q * 5.5,
      );
      // it keeps its eyes on whoever is in the room
      const yaw = Math.atan2(-body.position.x, 2.0 - body.position.z) * 0.85 + Math.sin(t * 0.21) * 0.3 * (1 - near) + q * 2.6;
      const vx = dt > 0 ? (body.position.x - lastX) / dt : 0;
      lastX = body.position.x;
      roll += (THREE.MathUtils.clamp(-vx * 0.45, -0.4, 0.4) - roll) * (1 - Math.exp(-dt * 1.5));
      body.rotation.set(0.04 + 0.1 * Math.sin(t * 0.23) - 0.08 * near, yaw, roll + Math.sin(t * 0.37) * 0.07 + near * 0.12, "YXZ");
      body.scale.setScalar(SCALE * (1 - Math.max(0, (q - 0.86) / 0.14)));
      body.visible = q < 0.999;
    },
    tap(point) {
      since = 0;
      recoil = 1;
      own.uFlash.value = 1;
      knock.set(THREE.MathUtils.clamp(point.x * 0.85, -1.2, 1.2), THREE.MathUtils.clamp(point.y - 0.12, 0.7, 2.5), -5.15);
    },
  };
}
