/** The last step of every picture: glow around lights, film-like tones, a soft vignette and a little grain. */
import { Canvas, Program, type Texture } from "./gl";
import { NOISE, SQUASH } from "./shaders/common";

const FULL = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}
`;

const SHRINK = /* glsl */ `
in vec2 vUv;
out vec4 color;
uniform sampler2D uSource;
uniform vec2 uStep;
uniform bool uFirst;
${SQUASH}
vec3 at(float x, float y) {
  vec3 c = texture(uSource, vUv + vec2(x, y) * uStep).rgb;
  return uFirst ? min(stretch(c), 9.0) : c;
}
void main() {
  vec3 c = at(0.0, 0.0) * 0.25;
  c += (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.125;
  c += (at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, 2.0) + at(0.0, -2.0)) * 0.0625;
  if (uFirst) c *= smoothstep(0.35, 1.6, max(c.r, max(c.g, c.b))) * 0.9 + 0.1;
  color = vec4(c, 1.0);
}
`;

const GROW = /* glsl */ `
in vec2 vUv;
out vec4 color;
uniform sampler2D uSource;
uniform vec2 uStep;
uniform float uShare;
void main() {
  vec3 c = texture(uSource, vUv).rgb * 4.0;
  for (int k = 0; k < 4; k++) {
    vec2 d = vec2(k < 2 ? -1.0 : 1.0, k % 2 == 0 ? -1.0 : 1.0) * uStep;
    c += texture(uSource, vUv + d).rgb + texture(uSource, vUv + vec2(d.x, 0.0) * (k % 2 == 0 ? 1.0 : 0.0) + vec2(0.0, d.y) * (k % 2 == 0 ? 0.0 : 1.0)).rgb * 2.0;
  }
  color = vec4(c / 16.0 * uShare, 1.0);
}
`;

const LAST = /* glsl */ `
in vec2 vUv;
out vec4 color;
uniform sampler2D uSource, uGlow;
uniform float uExposure, uTime, uLid, uWarp;
uniform vec2 uSize;
${NOISE}
${SQUASH}

/** A film curve in the manner of AgX: bright colours fade to white instead of clipping. */
vec3 film(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 c2 = c * c, c4 = c2 * c2;
  c = 15.5 * c4 * c2 - 40.14 * c4 * c + 31.96 * c4 - 6.868 * c2 * c + 0.4298 * c2 + 0.1191 * c - 0.00232;
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(max(c, 0.0), vec3(1.22));
  c = grey + 1.26 * (c - grey);
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  return clamp(c, 0.0, 1.0);
}

void main() {
  vec2 uv = vUv, middle = vUv - 0.5;
  float r = dot(middle, middle);
  uv += middle * r * uWarp;
  vec3 c = stretch(texture(uSource, uv).rgb);
  if (uWarp != 0.0) {
    c.r = stretch(texture(uSource, uv + middle * r * uWarp * 0.12).rgb).r;
    c.b = stretch(texture(uSource, uv - middle * r * uWarp * 0.12).rgb).b;
  }
  c += texture(uGlow, uv).rgb * 0.13;
  c *= uExposure * (1.0 - 0.72 * r);
  c = film(c);
  // two eyelids that meet in the middle
  vec2 p = middle * 2.0;
  c *= smoothstep(-0.05, 0.35, mix(2.1, -0.35, uLid) * (1.0 - 0.3 * p.x * p.x) - abs(p.y));
  c += (hash(vUv * uSize + fract(uTime) * 61.0) - 0.5) / 90.0;
  color = vec4(c, 1.0);
}
`;

export class Finish {
  private readonly shrink: Program;
  private readonly grow: Program;
  private readonly last: Program;
  private readonly empty: WebGLVertexArrayObject;
  private steps: Canvas[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.shrink = new Program(gl, "shrink", FULL, SHRINK);
    this.grow = new Program(gl, "grow", FULL, GROW);
    this.last = new Program(gl, "last", FULL, LAST);
    this.empty = gl.createVertexArray()!;
  }

  resize(width: number, height: number) {
    this.steps.forEach((step) => step.dispose());
    this.steps = [];
    // the glow always starts from about the same size, so it looks alike on every screen
    let h = Math.min(height / 2, 400), w = (h * width) / height;
    for (let k = 0; k === 0 || (k < 6 && h > 4); k++) {
      this.steps.push(new Canvas(this.gl, Math.max(1, Math.round(w)), Math.max(1, Math.round(h))));
      w /= 2;
      h /= 2;
    }
  }

  run(source: Canvas, width: number, height: number, look: { exposure: number; time: number; lid: number; warp: number }) {
    const { gl, steps } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.empty);
    let from: { color: Texture; width: number; height: number } = source;
    steps.forEach((step, k) => {
      step.begin();
      this.shrink.use({ uSource: from.color, uStep: [1 / from.width * (k ? 1 : from.width / step.width / 2), 1 / from.height * (k ? 1 : from.height / step.height / 2)], uFirst: k === 0 });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = step;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let k = steps.length - 1; k > 0; k--) {
      steps[k - 1].begin();
      this.grow.use({ uSource: steps[k].color, uStep: [1 / steps[k].width, 1 / steps[k].height], uShare: 0.85 });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    this.last.use({ uSource: source.color, uGlow: steps[0].color, uExposure: look.exposure, uTime: look.time, uLid: look.lid, uWarp: look.warp, uSize: [width, height] });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
