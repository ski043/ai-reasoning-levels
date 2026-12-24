/*
 * The water itself: a dark gradient with slow shafts and veils of light, and,
 * once the eyes have adapted, clouds of faint living light far away.
 */
import * as THREE from "three";
import { mesh, oceanMaterial, type Part, type Quality, type Shared } from "./common";

export function createBackdrop(shared: Shared, quality: Quality): Part {
  const material = oceanMaterial(shared, {
    side: THREE.BackSide,
    depthWrite: false,
    vertex: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        gl_Position.z = gl_Position.w * 0.99999; // never clipped, always behind
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      varying vec3 vWorld;

      float fbmB(vec3 p) {
        float v = noise3(p)*0.55 + noise3(p*2.13+3.1)*0.29;
        ${quality === "high" ? "v += noise3(p*4.4+9.2)*0.16;" : "v += 0.08;"}
        return v;
      }

      void main() {
        vec3 d = normalize(vWorld - cameraPosition);
        vec3 col = waterColor(d);
        float open = 1.0 - 0.6*uPresence;

        // shafts falling from somewhere impossibly far above, slowly drifting
        float sx = (d.x - 0.12) / (d.y + 0.72);
        float a = noise2(vec2(sx*7.0 + uTime*0.055, uTime*0.021));
        float b = noise2(vec2(sx*19.0 - uTime*0.083, 4.7 + uTime*0.017));
        float shaft = smoothstep(0.22, 0.80, a*0.65 + b*0.45) ;
        shaft *= smoothstep(-0.08, 0.30, d.y) * (1.0 - 0.55*smoothstep(0.35, 0.95, d.y));
        shaft *= 0.75 + 0.25*noise2(vec2(sx*3.0, d.y*4.0 - uTime*0.05));
        col += mix(vec3(0.0016, 0.0170, 0.0270), vec3(0.0012, 0.0075, 0.0170), uDark) * shaft * open;

        // veils: long soft layers of turbid water sliding past each other
        float v = fbmB(vec3(d.x*2.4 + uTime*0.011, d.y*9.0 - uTime*0.006, d.z*2.0));
        float band = 1.0 - smoothstep(0.06, 0.55, abs(d.y - 0.06));
        col += vec3(0.0008, 0.0085, 0.0145) * smoothstep(0.46, 0.82, v) * band * (1.0 - 0.25*uDark) * open;
        col *= 1.0 - 0.22*smoothstep(0.52, 0.20, v) * band;

        // the adapted eye finds clouds of living light
        if (uDark > 0.01) {
          float n = fbmB(d*4.2 + vec3(0.0, uTime*0.007, uTime*0.004));
          float m = fbmB(d*3.0 + vec3(11.0, -uTime*0.005, 2.0));
          vec3 neb = vec3(0.000, 0.022, 0.024) * smoothstep(0.52, 0.86, n)
                   + vec3(0.011, 0.004, 0.034) * smoothstep(0.54, 0.90, m);
          float dust = smoothstep(0.55, 0.9, noise3(d*26.0)) * smoothstep(0.45, 0.8, n);
          neb += vec3(0.002, 0.020, 0.018) * dust;
          col += neb * uDark * uDark * open * smoothstep(-0.22, 0.05, d.y);
        }

        col += (hash13(vec3(gl_FragCoord.xy, fract(uTime*7.0))) - 0.5) * 0.0011;
        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `,
  });
  const sphere = mesh(new THREE.SphereGeometry(70, 32, 20), material, 50);
  sphere.position.set(0, 1.85, -4);
  return { objects: [sphere] };
}
