// The browser side of shared/grade.ts: the same maths as a fragment shader.
import type { GradeParams } from '../../../shared/grade.ts';
import { gradePixels } from '../../../shared/grade.ts';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0,1); }`;

const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D img; uniform sampler2D lut;
uniform float saturation, vignette, tolerance, softness;
uniform bool useKey; uniform vec3 keyColor; uniform int dom;
float ss(float a,float b,float x){ float t=clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
vec2 cbcr(vec3 c){ return vec2(dot(c,vec3(-.1146,-.3854,.5)), dot(c,vec3(.5,-.4542,-.0458))); }
void main(){
  vec4 s = texture(img, uv);
  vec3 c = s.rgb; float a = s.a;
  if (useKey) {
    float d = distance(cbcr(c), cbcr(keyColor));
    float k = ss(tolerance*.5, tolerance*.5 + softness*.5 + .001, d);
    a *= k;
    if (dom==1) { float m=max(c.r,c.b); c.g=min(c.g, m+(c.g-m)*k*k); }
    else if (dom==2) { float m=max(c.r,c.g); c.b=min(c.b, m+(c.b-m)*k*k); }
    else { float m=max(c.g,c.b); c.r=min(c.r, m+(c.r-m)*k*k); }
  }
  vec3 i = floor(c*255.+.001);
  c = vec3(texelFetch(lut, ivec2(int(i.r),0),0).r, texelFetch(lut, ivec2(int(i.g),0),0).g, texelFetch(lut, ivec2(int(i.b),0),0).b);
  float l = dot(c, vec3(.2126,.7152,.0722));
  c = l + (c-l)*(1.+saturation);
  vec2 q = uv*2.-1.;
  c *= 1. - vignette*ss(.25,1.05, sqrt(dot(q,q)/2.));
  o = vec4(clamp(c,0.,1.)*a, a);
}`;

let gl: WebGL2RenderingContext | null = null;
let glCanvas: HTMLCanvasElement;
let program: WebGLProgram;
let imageTex: WebGLTexture, lutTex: WebGLTexture;
let lutSig = '';
let failed = false;

function setup() {
  glCanvas = document.createElement('canvas');
  gl = glCanvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return (failed = true);
  const g = gl;
  const shader = (type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) console.error(g.getShaderInfoLog(s));
    return s;
  };
  program = g.createProgram()!;
  g.attachShader(program, shader(g.VERTEX_SHADER, VS));
  g.attachShader(program, shader(g.FRAGMENT_SHADER, FS));
  g.linkProgram(program);
  g.useProgram(program);
  const buf = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, buf);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const loc = g.getAttribLocation(program, 'p');
  g.enableVertexAttribArray(loc);
  g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  const tex = () => {
    const t = g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, t);
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.NEAREST], [g.TEXTURE_MAG_FILTER, g.NEAREST], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
    return t;
  };
  imageTex = tex();
  lutTex = tex();
  g.uniform1i(g.getUniformLocation(program, 'img'), 0);
  g.uniform1i(g.getUniformLocation(program, 'lut'), 1);
  glCanvas.addEventListener('webglcontextlost', () => {
    gl = null;
    lutSig = '';
  });
}

const targets = new Map<string, HTMLCanvasElement>();

/** Grades `source` (w×h pixels) into a canvas kept for this layer. */
export function gradeImage(key: string, source: CanvasImageSource, w: number, h: number, p: GradeParams): HTMLCanvasElement {
  let out = targets.get(key);
  if (!out) targets.set(key, (out = document.createElement('canvas')));
  if (out.width !== w || out.height !== h) {
    out.width = w;
    out.height = h;
  }
  const ctx = out.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  if (!gl && !failed) setup();
  if (!gl) {
    // No WebGL: the slower pixel loop gives the same result.
    ctx.drawImage(source, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    gradePixels(data.data, w, h, p);
    ctx.putImageData(data, 0, 0);
    return out;
  }
  const g = gl;
  if (glCanvas.width !== w || glCanvas.height !== h) {
    glCanvas.width = w;
    glCanvas.height = h;
  }
  g.viewport(0, 0, w, h);
  g.activeTexture(g.TEXTURE0);
  g.bindTexture(g.TEXTURE_2D, imageTex);
  g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, source as TexImageSource);
  g.activeTexture(g.TEXTURE1);
  g.bindTexture(g.TEXTURE_2D, lutTex);
  if (lutSig !== p.signature) {
    const rgba = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) rgba.set([p.lut[i * 3], p.lut[i * 3 + 1], p.lut[i * 3 + 2], 255], i * 4);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 256, 1, 0, g.RGBA, g.UNSIGNED_BYTE, rgba);
    lutSig = p.signature;
  }
  const u = (n: string) => g.getUniformLocation(program, n);
  g.uniform1f(u('saturation'), p.saturation);
  g.uniform1f(u('vignette'), p.vignette);
  g.uniform1i(u('useKey'), p.chroma ? 1 : 0);
  if (p.chroma) {
    const { r, g: gg, b } = p.chroma;
    g.uniform3f(u('keyColor'), r / 255, gg / 255, b / 255);
    g.uniform1f(u('tolerance'), p.chroma.tolerance);
    g.uniform1f(u('softness'), p.chroma.softness);
    g.uniform1i(u('dom'), gg >= r && gg >= b ? 1 : b >= r ? 2 : 0);
  }
  g.drawArrays(g.TRIANGLES, 0, 3);
  ctx.drawImage(glCanvas, 0, 0);
  return out;
}
