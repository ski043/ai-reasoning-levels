import * as T from "three";
import { canvasMap, randomSequence, TAU } from "./forms";

// Cast a dense field of rays through a small periodic wave surface. Where the
// refracted rays converge, they leave the bright threads of a caustic.
function rippleTile() {
  const W = 512,
    n = 1024;
  const pixels = new Float32Array(W * W);
  const rand = randomSequence(283);
  const waves = Array.from({ length: 14 }, () => {
    const phase = rand() * TAU,
      angle = rand() * TAU,
      length = 2 + rand() * 6;
    const a = Math.round(Math.cos(angle) * length),
      b = Math.round(Math.sin(angle) * length);
    const sin = Float32Array.from(
      { length: n },
      (_, i) => (Math.sin(phase + (TAU * i) / n) * 37) / (length * length),
    );
    return { a, b, sin };
  });
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      let x = i * 0.5,
        y = j * 0.5;
      for (const { a, b, sin } of waves) {
        const slope = sin[(i * a + j * b) & 1023];
        x += a * slope;
        y += b * slope;
      }
      const u = Math.floor(x),
        v = Math.floor(y),
        dx = x - u,
        dy = y - v;
      pixels[(u & 511) + (v & 511) * W] += (1 - dx) * (1 - dy);
      pixels[((u + 1) & 511) + (v & 511) * W] += dx * (1 - dy);
      pixels[(u & 511) + ((v + 1) & 511) * W] += (1 - dx) * dy;
      pixels[((u + 1) & 511) + ((v + 1) & 511) * W] += dx * dy;
    }
  const tile = canvasMap(W, W, (c) => {
    const d = c.createImageData(W, W);
    pixels.forEach((light, i) => {
      d.data[4 * i] = d.data[4 * i + 1] = d.data[4 * i + 2] = Math.max(0, (light - 3) * 16);
      d.data[4 * i + 3] = 255;
    });
    c.putImageData(d, 0, 0);
  });
  tile.colorSpace = T.NoColorSpace;
  return tile;
}

export function refraction(scene: T.Scene) {
  const map = { value: rippleTile() },
    time = { value: 0 },
    power = { value: 1 };
  const materials = new Set<T.MeshStandardMaterial>();
  scene.traverse((o) => {
    if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) materials.add(o.material);
  });
  for (const material of materials) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.waveMap = map;
      shader.uniforms.phase = time;
      shader.uniforms.power = power;
      shader.vertexShader =
        "varying vec3 place;\n" +
        shader.vertexShader.replace(
          "#include <worldpos_vertex>",
          "#include <worldpos_vertex>\nplace=(modelMatrix*vec4(transformed,1.)).xyz;",
        );
      shader.fragmentShader =
        `varying vec3 place;
          uniform float phase,power;
          uniform sampler2D waveMap;
        ` +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
          vec2 w=vec2(place.x-.19*place.z,place.z+place.y*1.86)*.186;
          float mask=1.-smoothstep(-2.,4.65,place.z);
          mask*=1.-smoothstep(3.3,5.4,place.x*sign(place.x));
          vec2 flow=vec2(sin(phase*.36+2.*w.y),cos(phase*.427+2.*w.x));
          float wave=texture2D(waveMap,w+flow*.039+phase*.008).r;
          wave*=texture2D(waveMap,w*1.07-flow*.026+phase*.008).r+.214;
          vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
          float facing=max(0.,dot(worldNormal,vec3(-.15,.71,-.69)));
          outgoingLight+=mask*wave*facing*power*vec3(.082,.49,.61)*(diffuseColor.rgb+.157);
          #include <opaque_fragment>`,
        );
    };
  }
  return {
    update(t: number, on: number) {
      time.value = t;
      power.value = 1.65 - 1.06 * on;
    },
    dispose() {
      map.value.dispose();
    },
  };
}
