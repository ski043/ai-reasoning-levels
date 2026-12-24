// Preview pictures of transparent videos are stacked: colour on top, transparency as grey below. Puts them together.

// Compression lets a trace of colour leak into the transparency next to it, so the ends of its scale are cut off by 2 %.

type Stacked = VideoFrame | ImageBitmap;
const sizeOf = (s: Stacked) => ('displayWidth' in s ? { w: s.displayWidth, h: s.displayHeight } : { w: s.width, h: s.height });

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D stacked;
out vec4 result;
void main() {
  ivec2 size = textureSize(stacked, 0), p = ivec2(gl_FragCoord.xy);
  p.y = size.y / 2 - 1 - p.y;
  float alpha = clamp((texelFetch(stacked, p + ivec2(0, size.y / 2), 0).r - 0.02) / 0.96, 0.0, 1.0);
  result = vec4(texelFetch(stacked, p, 0).rgb * alpha, alpha);
}`;

interface Joiner { canvas: OffscreenCanvas; gl: WebGL2RenderingContext }
let joiner: Joiner | null | undefined;

function makeJoiner(): Joiner | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(16, 16), gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  return { canvas, gl };
}

function onCpu(src: Stacked, w: number, h: number): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = 2 * h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, 2 * h);
  const colour = ctx.getImageData(0, 0, w, h), alpha = ctx.getImageData(0, h, w, h).data;
  for (let i = 0; i < alpha.length; i += 4) colour.data[i + 3] = (alpha[i] - 5.1) / 0.96;
  return createImageBitmap(colour);
}

/** One picture of half the height with real transparency. Does not close `src`. */
export async function unstack(src: Stacked): Promise<ImageBitmap> {
  const { w, h: both } = sizeOf(src), h = both >> 1;
  if (joiner?.gl.isContextLost()) joiner = undefined;
  joiner ??= joiner === null ? null : makeJoiner();
  if (!joiner) return onCpu(src, w, h);
  const { canvas, gl } = joiner;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return canvas.transferToImageBitmap();
}
