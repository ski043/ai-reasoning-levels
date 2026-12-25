// GLSL for the WebGL2 compositor. Every formula mirrors server/render/cpu; change both or
// neither (test/unit/parity.test.ts compares them pixel by pixel).
// All offscreen targets keep row 0 = top of the picture, so gl_FragCoord is in the output
// coordinates of the specification; only the final blit to the canvas flips.

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
`;

export const VERTEX = `${HEADER}
uniform vec4 uBox;
uniform vec2 uTarget;
void main() {
  vec2 p = vec2((gl_VertexID & 1) == 0 ? uBox.x : uBox.z, (gl_VertexID & 2) == 0 ? uBox.y : uBox.w);
  gl_Position = vec4(p / uTarget * 2.0 - 1.0, 0.0, 1.0);
}
`;

const HASH = `
float hash3(int x, int y, int z) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(z) * 1440662683u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  return float(h & 0xffffffu) / 16777216.0;
}
`;

const OUTLINE = `
uniform vec2 uSize;
uniform float uRadius;
uniform bool uEllipse;
float outline(vec2 q) {
  vec2 half_ = uSize * 0.5;
  if (uEllipse) {
    float k0 = length(q / half_);
    float k1 = length(q / (half_ * half_));
    return k1 < 1e-9 ? -min(half_.x, half_.y) : k0 * (k0 - 1.0) / k1;
  }
  vec2 d = abs(q) - (half_ - uRadius);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uRadius;
}
`;

export const LAYER = `${HEADER}
uniform sampler2D uSrc;
uniform sampler2D uDst;
uniform sampler3D uLut;
uniform vec4 uMapA;        // ax, bx, ay, by
uniform vec4 uMapC;        // minX, maxX, minY, maxY
uniform vec2 uCenter;
uniform vec2 uRot;         // cos, sin
uniform bool uSkew;
uniform float uReveal;
uniform bool uFlipH;
uniform bool uFlipV;
uniform bool uMirror;
uniform float uPixelate;
uniform float uGlitch;
uniform int uFrame;
uniform float uShift;
uniform float uSharpen;
uniform float uSharpenStep;
uniform bool uOpaque;
uniform bool uChroma;
uniform vec3 uKey;
uniform vec3 uKeyParams;   // similarity, smoothness, spill
uniform bool uGrade;
uniform float uVignette;
uniform float uGrain;
uniform bool uMasked;
uniform float uFeather;
uniform float uBorder;
uniform vec3 uBorderColor;
uniform float uOpacity;
uniform int uBlend;
out vec4 outColor;
${HASH}
${OUTLINE}
vec4 sampleAt(vec2 l) {
  ivec2 size = textureSize(uSrc, 0);
  float tx = clamp(l.x * uMapA.x + uMapA.y, uMapC.x, uMapC.y);
  float ty = clamp(l.y * uMapA.z + uMapA.w, uMapC.z, uMapC.w);
  int ix = int(tx);
  int iy = int(ty);
  float fx = tx - float(ix);
  float fy = ty - float(iy);
  int jx = min(ix + 1, size.x - 1);
  int jy = min(iy + 1, size.y - 1);
  vec4 c = mix(
    mix(texelFetch(uSrc, ivec2(ix, iy), 0), texelFetch(uSrc, ivec2(jx, iy), 0), fx),
    mix(texelFetch(uSrc, ivec2(ix, jy), 0), texelFetch(uSrc, ivec2(jx, jy), 0), fx), fy);
  if (uOpaque) return vec4(c.rgb, 1.0);
  if (c.a <= 0.0) return vec4(0.0);
  return vec4(c.rgb / c.a, c.a);
}

vec4 shifted(vec2 l) {
  vec4 c = sampleAt(l);
  if (uShift > 0.0) {
    c.r = sampleAt(l + vec2(uShift, 0.0)).r;
    c.b = sampleAt(l - vec2(uShift, 0.0)).b;
  }
  return c;
}

vec3 lutAt(ivec3 i) { return texelFetch(uLut, i, 0).rgb; }

vec3 grade(vec3 c) {
  int n = textureSize(uLut, 0).x;
  vec3 p = c * float(n - 1);
  ivec3 o = min(ivec3(p), ivec3(n - 2));
  vec3 f = p - vec3(o);
  ivec3 X = ivec3(1, 0, 0);
  ivec3 Y = ivec3(0, 1, 0);
  ivec3 Z = ivec3(0, 0, 1);
  ivec3 a;
  ivec3 b;
  vec4 w;
  if (f.x > f.y) {
    if (f.y > f.z) { a = X; b = X + Y; w = vec4(1.0 - f.x, f.x - f.y, f.y - f.z, f.z); }
    else if (f.x > f.z) { a = X; b = X + Z; w = vec4(1.0 - f.x, f.x - f.z, f.z - f.y, f.y); }
    else { a = Z; b = X + Z; w = vec4(1.0 - f.z, f.z - f.x, f.x - f.y, f.y); }
  } else if (f.z > f.y) { a = Z; b = Y + Z; w = vec4(1.0 - f.z, f.z - f.y, f.y - f.x, f.x); }
  else if (f.z > f.x) { a = Y; b = Y + Z; w = vec4(1.0 - f.y, f.y - f.z, f.z - f.x, f.x); }
  else { a = Y; b = X + Y; w = vec4(1.0 - f.y, f.y - f.x, f.x - f.z, f.z); }
  return w.x * lutAt(o) + w.y * lutAt(o + a) + w.z * lutAt(o + b) + w.w * lutAt(o + ivec3(1));
}

float softLight(float b, float s) {
  if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
  float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
  return b + (2.0 * s - 1.0) * (d - b);
}

float blendChannel(float b, float s) {
  if (uBlend == 1) return b * s;
  if (uBlend == 2) return b + s - b * s;
  if (uBlend == 3) return b <= 0.5 ? 2.0 * b * s : 1.0 - 2.0 * (1.0 - b) * (1.0 - s);
  if (uBlend == 4) return min(1.0, b + s);
  if (uBlend == 5) return min(b, s);
  if (uBlend == 6) return max(b, s);
  if (uBlend == 7) return abs(b - s);
  return softLight(b, s);
}

void main() {
  vec2 pix = gl_FragCoord.xy;
  vec2 d = pix - uCenter;
  vec2 q = vec2(d.x * uRot.x + d.y * uRot.y, -d.x * uRot.y + d.y * uRot.x);
  vec2 l = q / uSize + 0.5;
  float sd = 0.0;
  float coverage = 1.0;
  if (uSkew) {
    sd = outline(q);
    if (sd >= 0.5) discard;
  } else {
    if (l.x < 0.0 || l.x >= 1.0 || l.y < 0.0 || l.y >= 1.0) discard;
    if (uMasked || uBorder > 0.0) sd = outline(q);
  }
  if (uReveal < 1.0 && l.x > uReveal) discard;
  if (uMasked || uSkew) {
    coverage = uFeather > 0.0 ? smoothstep(0.0, uFeather, -sd) : clamp(0.5 - sd, 0.0, 1.0);
    if (coverage <= 0.0) discard;
  }

  if (uFlipH) l.x = 1.0 - l.x;
  if (uFlipV) l.y = 1.0 - l.y;
  if (uMirror && l.x > 0.5) l.x = 1.0 - l.x;
  if (uPixelate > 0.0) l = (floor(l * uSize / uPixelate + 1e-3) + 0.5) * uPixelate / uSize;
  if (uGlitch > 0.0) {
    int band = int(floor(l.y * 32.0 + 1e-4));
    int step_ = uFrame / 2;
    if (hash3(band, step_, 7) < uGlitch * 0.5) l.x += (hash3(band, step_, 13) - 0.5) * 0.3 * uGlitch;
  }

  vec4 c = shifted(l);
  vec3 col = c.rgb;
  float alpha = c.a;
  if (uSharpen > 0.0) {
    vec2 dx = vec2(uSharpenStep / uSize.x, 0.0);
    vec2 dy = vec2(0.0, uSharpenStep / uSize.y);
    vec3 around = shifted(l - dx).rgb + shifted(l + dx).rgb + shifted(l - dy).rgb + shifted(l + dy).rgb;
    col = clamp(col + uSharpen * (4.0 * col - around), 0.0, 1.0);
  }
  if (uChroma) {
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec2 uv = vec2((col.b - luma) / 1.8556, (col.r - luma) / 1.5748);
    float keyLuma = dot(uKey, vec3(0.2126, 0.7152, 0.0722));
    vec2 keyUv = vec2((uKey.b - keyLuma) / 1.8556, (uKey.r - keyLuma) / 1.5748);
    float lo = uKeyParams.x * 0.4;
    float hi = lo + uKeyParams.y * 0.3 + 0.001;
    alpha *= smoothstep(lo, hi, length(uv - keyUv));
    if (uKeyParams.z > 0.0) {
      if (uKey.g >= uKey.b) col.g = mix(col.g, min(col.g, max(col.r, col.b)), uKeyParams.z);
      else col.b = mix(col.b, min(col.b, max(col.r, col.g)), uKeyParams.z);
    }
  }
  if (uGrade) col = grade(col);
  if (uVignette > 0.0) {
    float r = length(l - 0.5) * 1.41421356;
    col *= 1.0 - uVignette * 0.85 * smoothstep(0.35, 1.05, r);
  }
  if (uGrain > 0.0) col += (hash3(int(pix.x), int(pix.y), uFrame) - 0.5) * uGrain * 0.25;
  col = clamp(col, 0.0, 1.0);
  if (uBorder > 0.0 && -sd < uBorder) col = uBorderColor;
  float a = alpha * coverage * uOpacity;
  if (a <= 0.0) discard;
  if (uBlend == 0) {
    outColor = vec4(col * a, a);
  } else {
    vec3 under = texelFetch(uDst, ivec2(pix), 0).rgb;
    vec3 mixed = vec3(blendChannel(under.r, col.r), blendChannel(under.g, col.g), blendChannel(under.b, col.b));
    outColor = vec4(mix(under, mixed, a), 1.0);
  }
}
`;

export const SHADOW = `${HEADER}
uniform vec2 uCenter;
uniform vec2 uOffset;
uniform vec2 uRot;
uniform float uReveal;
uniform float uSoft;
uniform float uStrength;
uniform vec3 uColor;
out vec4 outColor;
${OUTLINE}
void main() {
  vec2 d = gl_FragCoord.xy - uOffset - uCenter;
  vec2 q = vec2(d.x * uRot.x + d.y * uRot.y, -d.x * uRot.y + d.y * uRot.x);
  if (uReveal < 1.0 && q.x / uSize.x + 0.5 > uReveal) discard;
  float sd = outline(q);
  if (sd >= uSoft) discard;
  float a = uStrength * (1.0 - smoothstep(-uSoft, uSoft, sd));
  outColor = vec4(uColor * a, a);
}
`;

/** one 2x2 box reduction */
export const HALVE = `${HEADER}
uniform sampler2D uSrc;
uniform bool uZero;
uniform bool uOpaque;
out vec4 outColor;
void main() {
  ivec2 size = textureSize(uSrc, 0);
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  vec4 sum = vec4(0.0);
  for (int j = 0; j < 2; j++) {
    for (int i = 0; i < 2; i++) {
      ivec2 q = p + ivec2(i, j);
      if (uZero && (q.x >= size.x || q.y >= size.y)) continue;
      vec4 c = texelFetch(uSrc, min(q, size - 1), 0);
      if (uOpaque) c.a = 1.0;
      sum += c;
    }
  }
  outColor = floor(sum * 63.75 + 0.5) / 255.0;
}
`;

export const GAUSS = `${HEADER}
uniform sampler2D uSrc;
uniform ivec2 uDir;
uniform int uRadius;
uniform float uWeights[17];
uniform bool uZero;
uniform bool uOpaque;
out vec4 outColor;
vec4 at(ivec2 q, ivec2 size) {
  if (uZero && (q.x < 0 || q.y < 0 || q.x >= size.x || q.y >= size.y)) return vec4(0.0);
  vec4 c = texelFetch(uSrc, clamp(q, ivec2(0), size - 1), 0);
  if (uOpaque) c.a = 1.0;
  return c;
}
void main() {
  ivec2 size = textureSize(uSrc, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 sum = uWeights[0] * at(p, size);
  for (int i = 1; i <= uRadius; i++) sum += uWeights[i] * (at(p - uDir * i, size) + at(p + uDir * i, size));
  outColor = floor(sum * 255.0 + 0.5) / 255.0;
}
`;

/** one pass of the horizontal box blur of the whip transition */
export const BOX = `${HEADER}
uniform sampler2D uSrc;
uniform int uTaps;
uniform float uGap;
out vec4 outColor;
void main() {
  ivec2 size = textureSize(uSrc, 0);
  int y = int(gl_FragCoord.y);
  float x = floor(gl_FragCoord.x) - float(uTaps - 1) * uGap * 0.5;
  vec3 sum = vec3(0.0);
  for (int k = 0; k < uTaps; k++) {
    float t = clamp(x + float(k) * uGap, 0.0, float(size.x - 1));
    int i = int(t);
    sum += mix(texelFetch(uSrc, ivec2(i, y), 0).rgb, texelFetch(uSrc, ivec2(min(i + 1, size.x - 1), y), 0).rgb, t - float(i));
  }
  outColor = vec4(floor(sum / float(uTaps) * 255.0 + 0.5) / 255.0, 1.0);
}
`;

export const TRANSITION = `${HEADER}
uniform sampler2D uA;
uniform sampler2D uB;
uniform vec2 uFrameSize;
uniform vec2 uScale;       // output pixels -> texels of the (reduced) A and B
uniform int uType;
uniform float uP;
out vec4 outColor;
${HASH}
vec3 fetch(sampler2D s, vec2 t) {
  ivec2 size = textureSize(s, 0);
  t = clamp(t, vec2(0.0), vec2(size - 1));
  ivec2 i = ivec2(t);
  ivec2 j = min(i + 1, size - 1);
  vec2 f = t - vec2(i);
  return mix(
    mix(texelFetch(s, i, 0).rgb, texelFetch(s, ivec2(j.x, i.y), 0).rgb, f.x),
    mix(texelFetch(s, ivec2(i.x, j.y), 0).rgb, texelFetch(s, j, 0).rgb, f.x), f.y);
}
vec3 A(vec2 uv) { return fetch(uA, uv * uFrameSize - 0.5); }
vec3 B(vec2 uv) { return fetch(uB, uv * uFrameSize - 0.5); }
float mirrorInto(float v, float size) {
  float t = mod(v, 2.0 * size);
  return t > size ? 2.0 * size - t : t;
}
void main() {
  vec2 pix = gl_FragCoord.xy;
  vec2 uv = pix / uFrameSize;
  float u = uv.x;
  float v = uv.y;
  float p = uP;
  ivec2 at = ivec2(pix);
  vec3 c;
  if (uType == 0) c = mix(texelFetch(uA, at, 0).rgb, texelFetch(uB, at, 0).rgb, p);
  else if (uType == 1) c = p < 0.5 ? texelFetch(uA, at, 0).rgb * (1.0 - 2.0 * p) : texelFetch(uB, at, 0).rgb * (2.0 * p - 1.0);
  else if (uType == 2) c = p < 0.5 ? mix(texelFetch(uA, at, 0).rgb, vec3(1.0), 2.0 * p) : mix(vec3(1.0), texelFetch(uB, at, 0).rgb, 2.0 * p - 1.0);
  else if (uType == 3) c = u > 1.0 - p ? texelFetch(uB, at, 0).rgb : texelFetch(uA, at, 0).rgb;
  else if (uType == 4) c = u < p ? texelFetch(uB, at, 0).rgb : texelFetch(uA, at, 0).rgb;
  else if (uType == 5) c = v > 1.0 - p ? texelFetch(uB, at, 0).rgb : texelFetch(uA, at, 0).rgb;
  else if (uType == 6) c = v < p ? texelFetch(uB, at, 0).rgb : texelFetch(uA, at, 0).rgb;
  else if (uType == 7) c = u < 1.0 - p ? A(vec2(u + p, v)) : B(vec2(u - 1.0 + p, v));
  else if (uType == 8) c = u > p ? A(vec2(u - p, v)) : B(vec2(u + 1.0 - p, v));
  else if (uType == 9) c = v < 1.0 - p ? A(vec2(u, v + p)) : B(vec2(u, v - 1.0 + p));
  else if (uType == 10) c = v > p ? A(vec2(u, v - p)) : B(vec2(u, v + 1.0 - p));
  else if (uType == 11) c = mix(A((uv - 0.5) / (1.0 + 0.6 * p) + 0.5), B((uv - 0.5) / (1.6 - 0.6 * p) + 0.5), smoothstep(0.2, 0.8, p));
  else if (uType == 12) {
    float r = p * length(uFrameSize) * 0.5;
    float m = clamp(r - length(pix - uFrameSize * 0.5) + 0.5, 0.0, 1.0);
    c = mix(texelFetch(uA, at, 0).rgb, texelFetch(uB, at, 0).rgb, m);
  }
  else if (uType == 13) c = mix(fetch(uA, pix * uScale.x - 0.5), fetch(uB, pix * uScale.y - 0.5), p);
  else if (uType == 14) {
    float a0 = p * 1.5707963267948966;
    float a1 = (p - 1.0) * 1.5707963267948966;
    vec2 d = pix - uFrameSize * 0.5;
    vec2 qa = uFrameSize * 0.5 + vec2(d.x * cos(a0) + d.y * sin(a0), -d.x * sin(a0) + d.y * cos(a0)) / (1.0 + p);
    vec2 qb = uFrameSize * 0.5 + vec2(d.x * cos(a1) + d.y * sin(a1), -d.x * sin(a1) + d.y * cos(a1)) / (2.0 - p);
    vec3 a = fetch(uA, vec2(mirrorInto(qa.x, uFrameSize.x), mirrorInto(qa.y, uFrameSize.y)) - 0.5);
    vec3 b = fetch(uB, vec2(mirrorInto(qb.x, uFrameSize.x), mirrorInto(qb.y, uFrameSize.y)) - 0.5);
    c = mix(a, b, smoothstep(0.0, 1.0, p));
  }
  else {
    int band = int(floor(v * 24.0 + 1e-4));
    int step_ = int(floor(p * 12.0));
    bool pickB = hash3(band, step_, 3) < p;
    float amp = 1.0 - abs(2.0 * p - 1.0);
    u += (hash3(band, step_, 5) - 0.5) * 0.2 * amp;
    float off = 0.02 * amp;
    vec2 r = vec2(clamp(u + off, 0.0, 1.0), v);
    vec2 g = vec2(clamp(u, 0.0, 1.0), v);
    vec2 b = vec2(clamp(u - off, 0.0, 1.0), v);
    c = pickB ? vec3(B(r).r, B(g).g, B(b).b) : vec3(A(r).r, A(g).g, A(b).b);
  }
  outColor = vec4(c, 1.0);
}
`;

export const SOLID = `${HEADER}
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }
`;

/** offscreen target -> canvas, which has row 0 at the bottom */
export const PRESENT = `${HEADER}
uniform sampler2D uSrc;
out vec4 outColor;
void main() {
  ivec2 size = textureSize(uSrc, 0);
  outColor = vec4(texelFetch(uSrc, ivec2(int(gl_FragCoord.x), size.y - 1 - int(gl_FragCoord.y)), 0).rgb, 1.0);
}
`;
