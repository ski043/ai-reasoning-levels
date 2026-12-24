import { AddEquation, CustomBlending, DoubleSide, OneFactor, OneMinusSrcAlphaFactor, type Material } from "three";
import type { Materials } from "./materials";
import { GLSL_NOISE } from "./world";

/** The window glass: the room's own reflection, and after the breach, the sea running off it. */
export function panes(materials: Materials): Material {
  const m = materials.make("enamel", false, {
    rough: 0.03,
    extra: (s) => {
      s.fragmentShader = s.fragmentShader
        .replace("#include <normal_fragment_maps>", /* glsl */ `#include <normal_fragment_maps>
          // Old glass is never quite flat.
          vec2 pane = vec2(atan(vRoom.x, -vRoom.z) * 5.2, vRoom.y);
          vec2 warp = vec2(sin(pane.x * 5.1 + pane.y * 2.3), sin(pane.y * 6.7 + pane.x * 1.9)) * .006;
          float sheet = 0., drops = 0.; vec2 dropN = vec2(0.);
          if (uWet > .004) {
            // The sea leaves in sheets, then in rivulets, then only beads are left.
            vec2 fall = vec2(pane.x * 1.7 + sin(pane.y * 1.1) * .2, pane.y * .55 + uTime * .85);
            sheet = smoothstep(.55, 1., uWet) * smoothstep(.42, .72, fbm2(fall * 2. + fbm2(fall * 3.) * .9));
            for (int i = 0; i < 2; i++) {
              float lanes = i == 0 ? 2.3 : 4.1, lx = pane.x * lanes + float(i) * .37, id = floor(lx) + float(i) * 71.;
              float wander = (noise2(vec2(id * 3.7, pane.y * 2.6)) - .5) * .42 + (noise2(vec2(id, pane.y * 9.)) - .5) * .09;
              float x = (fract(lx) - .5 - wander) / lanes;
              float ph = fract(uTime * mix(.09, .22, hash11(id + 2.)) + hash11(id * 1.7));
              float above = pane.y - mix(3.9, .1, ph * ph * .35 + ph * .75);
              float on = step(hash11(id + 5.), uWet * 1.05);
              float trail = exp(-x * x / (i == 0 ? 2.2e-5 : 9e-6)) * smoothstep(0., .03, above) * exp(-above * 2.1) * (.55 + .45 * noise2(vec2(id, pane.y * 24.)));
              float head = exp(-x * x / 5e-5 - above * above / 2.2e-4);
              float v = max(trail * .6, head) * on;
              drops = max(drops, v); dropN += vec2(x * 170., -above * 40. * step(abs(above), .03)) * v;
            }
            for (int i = 0; i < 2; i++) {
              float scale = i == 0 ? 9. : 21.;
              vec2 g = pane * scale + float(i) * 4.3, cell = floor(g);
              float id = hash21(cell);
              vec2 off = fract(g) - .5 - (vec2(hash21(cell + 7.), hash21(cell + 19.)) - .5) * .6;
              float size = .04 + .12 * hash21(cell + 31.);
              float bead = smoothstep(size, size * .55, length(off * vec2(1., .86))) * step(id, uWet * (i == 0 ? .30 : .42));
              drops = max(drops, bead); dropN += off / size * bead;
            }
            dropN = clamp(dropN, -1.5, 1.5);
          }
          normal = normalize(normal + (viewMatrix * vec4(warp.x + dropN.x * .6, warp.y - dropN.y * .6, warp.x, 0.)).xyz);`)
        .replace("varying vec4 vTint;", `varying vec4 vTint;\n${GLSL_NOISE}`)
        .replace("#include <opaque_fragment>", /* glsl */ `
          // A drop is a small lens: the bright sky shows upside down, in its lower half.
          vec3 through = uSea * .8 + uWaterTop * .25 * smoothstep(1., .0, uDawn) + uSun * vec3(1., .62, .36) * .22;
          vec3 wetLight = through * (drops * mix(.10, .85, smoothstep(.5, -.7, dropN.y)) + sheet * .30);
          // The breach itself: white water, torn by its own speed.
          vec2 rush = vec2(pane.x * 1.3, pane.y * .7 - uTime * 2.6);
          float torn = fbm2(rush + fbm2(rush * 2.3) * 1.4);
          float white = smoothstep(1.02 - uFoam, 1.32 - uFoam, torn + .22);
          vec3 foam = (uWaterTop * 1.5 + uSea * .9) * (.45 + .9 * torn) + uLamp * vec3(.30, .20, .11);
          float a = clamp(.02 + white * .92 + drops * .30 + sheet * .12, 0., 1.);
          gl_FragColor = vec4((outgoingLight - reflectedLight.directSpecular * .985) * (1. - white) + wetLight + foam * white, a);`);
    },
  });
  m.color.setScalar(0);
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.blending = CustomBlending;
  m.blendEquation = AddEquation;
  m.blendSrc = OneFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  return m;
}
