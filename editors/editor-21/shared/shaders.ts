// GLSL ES 3.0, compiled by the browser and, on the server, by ANGLE through headless-gl.
// Everything is drawn "top down": row 0 of every framebuffer is the top of the picture.

/** A quad given by centre, size and rotation in project pixels. */
export const QUAD_VS = `#version 300 es
uniform vec2 u_canvas;
uniform vec2 u_center;
uniform vec2 u_size;
uniform float u_rotation;
uniform float u_pad;
out vec2 v_local;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) - 0.5;
  vec2 local = corner * (u_size + u_pad * 2.0);
  v_local = local;
  float c = cos(u_rotation), s = sin(u_rotation);
  vec2 p = u_center + vec2(c * local.x - s * local.y, s * local.x + c * local.y);
  gl_Position = vec4(p / u_canvas * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const FULL_VS = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const COMMON = `
precision highp float;
precision highp int;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float sdRoundBox(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float sdEllipse(vec2 p, vec2 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-6);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

export const LAYER_FS = `#version 300 es
${COMMON}
in vec2 v_local;
out vec4 outColor;

uniform sampler2D u_tex;
uniform sampler2D u_backdrop;
uniform vec2 u_viewport;
uniform vec4 u_uvRect;
uniform vec2 u_size;
uniform float u_px;          // output pixels per project pixel
uniform float u_radius;
uniform float u_border;
uniform vec4 u_borderColor;
uniform float u_opacity;
uniform float u_dim;
uniform vec2 u_flip;
uniform int u_mask;          // 0 none, 1 rect, 2 ellipse
uniform float u_feather;
uniform int u_overlayBlend;

uniform int u_adjust;
uniform float u_exposure, u_contrast, u_highlights, u_shadows, u_saturation, u_vibrance;
uniform float u_temperature, u_tint, u_hue, u_fade, u_vignette, u_grain, u_sharpen;
uniform float u_seed;

uniform float u_lookAmount;
uniform mat3 u_lookMatrix;
uniform vec3 u_lookOffset, u_lookShadows, u_lookHighlights;
uniform float u_lookSat, u_lookContrast, u_lookLift;

uniform int u_chroma;
uniform vec3 u_key;
uniform float u_similarity, u_smoothness, u_spill;

uniform int u_effect;        // 1 glitch, 2 rgb-split, 3 vhs, 4 pixelate, 5 mirror
uniform float u_amount;
uniform float u_time;

vec2 toCbCr(vec3 c) {
  float y = luma(c);
  return vec2((c.b - y) / 1.8556, (c.r - y) / 1.5748);
}

vec4 fetch(vec2 uv) {
  vec4 t = texture(u_tex, clamp(uv, u_uvRect.xy, u_uvRect.zw));
  return t;
}

vec3 adjust(vec3 c, vec2 uv01) {
  c *= pow(2.0, u_exposure * 1.4);
  float cf = u_contrast >= 0.0 ? 1.0 + u_contrast : 1.0 + u_contrast * 0.75;
  c = (c - 0.5) * cf + 0.5;
  float l = luma(clamp(c, 0.0, 1.0));
  c += u_highlights * 0.3 * smoothstep(0.4, 1.0, l);
  c += u_shadows * 0.3 * (1.0 - smoothstep(0.0, 0.6, l));
  c = clamp(c, 0.0, 1.0);
  c.r += u_temperature * 0.11;
  c.b -= u_temperature * 0.11;
  c.g -= u_tint * 0.08;
  c.r += u_tint * 0.04;
  c.b += u_tint * 0.04;
  l = luma(c);
  float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(l), c, 1.0 + u_vibrance * (1.0 - clamp(sat, 0.0, 1.0)));
  c = mix(vec3(luma(c)), c, 1.0 + u_saturation);
  if (u_hue != 0.0) {
    float a = u_hue * 3.14159265;
    float y = dot(c, vec3(0.299, 0.587, 0.114));
    float i = dot(c, vec3(0.596, -0.274, -0.322));
    float q = dot(c, vec3(0.211, -0.523, 0.312));
    float ca = cos(a), sa = sin(a);
    float i2 = i * ca - q * sa;
    float q2 = i * sa + q * ca;
    c = vec3(y + 0.956 * i2 + 0.621 * q2, y - 0.272 * i2 - 0.647 * q2, y - 1.106 * i2 + 1.703 * q2);
  }
  if (u_fade != 0.0) c = c * (1.0 - u_fade * 0.3) + u_fade * 0.16;
  return clamp(c, 0.0, 1.0);
}

vec3 applyLook(vec3 c) {
  vec3 o = u_lookMatrix * c + u_lookOffset;
  o = mix(vec3(luma(o)), o, u_lookSat);
  o = (o - 0.5) * u_lookContrast + 0.5;
  float l = clamp(luma(o), 0.0, 1.0);
  o += u_lookShadows * (1.0 - l) * (1.0 - l) + u_lookHighlights * l * l;
  o = u_lookLift + o * (1.0 - u_lookLift);
  return mix(c, clamp(o, 0.0, 1.0), u_lookAmount);
}

void main() {
  vec2 uv01 = v_local / u_size + 0.5;
  if (u_flip.x > 0.5) uv01.x = 1.0 - uv01.x;
  if (u_flip.y > 0.5) uv01.y = 1.0 - uv01.y;
  if (u_effect == 5 && uv01.x > 0.5) uv01.x = mix(uv01.x, 1.0 - uv01.x, step(0.001, u_amount));

  vec2 span = u_uvRect.zw - u_uvRect.xy;
  vec2 uv = u_uvRect.xy + uv01 * span;
  float split = 0.0;

  if (u_effect == 1) {
    float tick = floor(u_time * 14.0);
    float band = floor(uv01.y * 18.0 + tick * 3.0);
    float r = hash(vec2(band, tick));
    if (r < u_amount * 0.4) uv.x += (hash(vec2(band + 7.0, tick)) - 0.5) * 0.14 * u_amount;
    split = 0.012 * u_amount * step(0.55, hash(vec2(tick, 3.0)));
  } else if (u_effect == 2) {
    split = 0.014 * u_amount;
  } else if (u_effect == 3) {
    uv.x += sin(uv01.y * 90.0 + u_time * 11.0) * 0.0016 * u_amount;
    split = 0.004 * u_amount;
  } else if (u_effect == 4 && u_amount > 0.0) {
    float n = mix(360.0, 18.0, pow(u_amount, 0.5));
    vec2 cells = vec2(n, max(1.0, floor(n * u_size.y / u_size.x)));
    uv = u_uvRect.xy + (floor(uv01 * cells) + 0.5) / cells * span;
  }

  vec4 tex = fetch(uv);
  if (split > 0.0) {
    vec4 r = fetch(uv + vec2(split, 0.0));
    vec4 b = fetch(uv - vec2(split, 0.0));
    tex = vec4(r.r, tex.g, b.b, max(tex.a, max(r.a, b.a)));
  }
  if (u_sharpen > 0.0) {
    // Step in output pixels, so preview and export sharpen the same detail.
    vec2 step_ = span / max(u_size * u_px, vec2(1.0)) * max(1.0, u_viewport.y / 720.0);
    vec3 n = fetch(uv + vec2(0.0, -step_.y)).rgb + fetch(uv + vec2(0.0, step_.y)).rgb
           + fetch(uv + vec2(-step_.x, 0.0)).rgb + fetch(uv + vec2(step_.x, 0.0)).rgb;
    float k = u_sharpen * 0.6;
    tex.rgb = clamp(tex.rgb * (1.0 + 4.0 * k) - n * k, 0.0, tex.a);
  }

  float alpha = tex.a;
  vec3 c = alpha > 0.0 ? tex.rgb / alpha : vec3(0.0);

  if (u_chroma == 1) {
    vec2 d = toCbCr(c) - toCbCr(u_key);
    float dist = length(d);
    float keyAlpha = smoothstep(u_similarity, u_similarity + u_smoothness + 0.001, dist);
    alpha *= keyAlpha;
    float spillMask = 1.0 - smoothstep(u_similarity, u_similarity + u_smoothness + u_spill + 0.001, dist);
    c = mix(c, vec3(luma(c)), spillMask * min(1.0, u_spill * 8.0));
  }

  if (u_adjust == 1) c = adjust(c, uv01);
  if (u_lookAmount > 0.0) c = applyLook(c);
  if (u_vignette != 0.0) {
    float d = length(uv01 - 0.5) * 1.41421;
    float v = smoothstep(0.35, 1.0, d);
    c = u_vignette > 0.0 ? c * (1.0 - u_vignette * v) : mix(c, vec3(1.0), -u_vignette * v);
  }
  if (u_grain > 0.0) {
    float n = hash(floor(uv01 * vec2(960.0, 960.0 * u_size.y / u_size.x)) + u_seed) - 0.5;
    c = clamp(c + n * u_grain * 0.28, 0.0, 1.0);
  }
  if (u_effect == 3) {
    float line = 0.5 + 0.5 * sin(uv01.y * 1400.0);
    c *= 1.0 - 0.18 * u_amount * line;
    c += (hash(uv01 * 631.0 + u_time) - 0.5) * 0.12 * u_amount;
    c = clamp(mix(c, vec3(luma(c)), 0.2 * u_amount), 0.0, 1.0);
  }

  // Edges: rounded corners, border and masks, anti-aliased in output pixels.
  float dist = u_mask == 2 ? sdEllipse(v_local, u_size * 0.5) : sdRoundBox(v_local, u_size * 0.5, u_radius);
  float coverage = clamp(0.5 - dist * u_px, 0.0, 1.0);
  if (u_border > 0.0) {
    float b = clamp(0.5 + (dist + u_border) * u_px, 0.0, 1.0);
    c = mix(c, u_borderColor.rgb, b * u_borderColor.a);
    alpha = mix(alpha, 1.0, b * u_borderColor.a);
  }
  if (u_mask != 0 && u_feather > 0.0) {
    float f = u_feather * min(u_size.x, u_size.y) * 0.5;
    coverage *= smoothstep(0.0, f, -dist);
  }
  alpha *= coverage * u_opacity;
  c *= u_dim;

  if (u_overlayBlend == 1) {
    vec3 base = texture(u_backdrop, gl_FragCoord.xy / u_viewport).rgb;
    c = mix(2.0 * base * c, 1.0 - 2.0 * (1.0 - base) * (1.0 - c), step(0.5, base));
  }
  outColor = vec4(c * alpha, alpha);
}
`;

export const SHADOW_FS = `#version 300 es
${COMMON}
in vec2 v_local;
out vec4 outColor;
uniform vec2 u_size;
uniform float u_radius;
uniform float u_blur;
uniform float u_opacity;
uniform int u_mask;
void main() {
  float d = u_mask == 2 ? sdEllipse(v_local, u_size * 0.5) : sdRoundBox(v_local, u_size * 0.5, u_radius);
  float a = (1.0 - smoothstep(-u_blur, u_blur, d)) * u_opacity;
  outColor = vec4(0.0, 0.0, 0.0, a);
}
`;

/** Draws a premultiplied texture (text bitmaps). */
export const SPRITE_FS = `#version 300 es
${COMMON}
in vec2 v_local;
out vec4 outColor;
uniform sampler2D u_tex;
uniform vec2 u_size;
uniform float u_opacity;
uniform float u_wipe;
void main() {
  vec2 uv = v_local / u_size + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) discard;
  float w = u_wipe >= 1.0 ? 1.0 : clamp((u_wipe * 1.04 - uv.x) / 0.04, 0.0, 1.0);
  outColor = texture(u_tex, uv) * (u_opacity * w);
}
`;

export const SHAPE_FS = `#version 300 es
${COMMON}
in vec2 v_local;
out vec4 outColor;
uniform vec2 u_size;
uniform float u_px;
uniform int u_type;        // 0 rect, 1 ellipse, 2 arrow, 3 line, 4 progress, 5 spotlight
uniform int u_filled;
uniform float u_stroke;
uniform float u_radius;
uniform vec4 u_color;
uniform float u_opacity;
uniform float u_progress;
uniform float u_strength;
uniform int u_ellipse;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}
float sdTriangle(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 e0 = b - a, e1 = c - b, e2 = a - c;
  vec2 v0 = p - a, v1 = p - b, v2 = p - c;
  vec2 q0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 q1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 q2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(q0, q0), s * (v0.x * e0.y - v0.y * e0.x)),
                   vec2(dot(q1, q1), s * (v1.x * e1.y - v1.y * e1.x))),
                   vec2(dot(q2, q2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
float cov(float d) { return clamp(0.5 - d * u_px, 0.0, 1.0); }

void main() {
  vec2 half_ = u_size * 0.5;
  vec2 p = v_local;
  float a = 0.0;
  if (u_type == 0 || u_type == 1) {
    float d = u_type == 1 ? sdEllipse(p, half_) : sdRoundBox(p, half_, min(u_radius, min(half_.x, half_.y)));
    a = u_filled == 1 ? cov(d) : cov(abs(d + u_stroke * 0.5) - u_stroke * 0.5);
    if (u_progress < 1.0) {
      float ang = fract(atan(p.y / max(half_.y, 1.0), p.x / max(half_.x, 1.0)) / 6.2831853 + 0.25);
      a *= step(ang, u_progress);
    }
  } else if (u_type == 2 || u_type == 3) {
    float t = max(u_stroke, 1.0);
    float x1 = -half_.x + u_size.x * u_progress;
    if (u_type == 3) {
      a = cov(sdSegment(p, vec2(-half_.x, 0.0), vec2(x1, 0.0)) - t * 0.5);
    } else {
      float head = min(max(t * 3.2, 8.0), u_size.x * 0.7);
      float shaft = sdSegment(p, vec2(-half_.x + t * 0.5, 0.0), vec2(max(-half_.x + t * 0.5, x1 - head * 0.8), 0.0)) - t * 0.5;
      float tri = sdTriangle(p, vec2(x1, 0.0), vec2(x1 - head, -head * 0.62), vec2(x1 - head, head * 0.62));
      a = max(cov(shaft), cov(tri));
    }
  } else if (u_type == 4) {
    float r = min(half_.y, half_.x);
    float track = cov(sdRoundBox(p, half_, r)) * 0.28;
    float w = u_size.x * u_progress;
    float bar = cov(sdRoundBox(p - vec2(-half_.x + w * 0.5, 0.0), vec2(w * 0.5, half_.y), min(r, w * 0.5)));
    a = w > 0.5 ? max(bar, track) : track;
  } else if (u_type == 5) {
    float d = u_ellipse == 1 ? sdEllipse(p, half_) : sdRoundBox(p, half_, u_radius);
    float soft = max(2.0 / u_px, min(half_.x, half_.y) * 0.12);
    a = smoothstep(-soft, soft, d) * u_strength * 0.9;
    outColor = vec4(0.0, 0.0, 0.0, a * u_opacity);
    return;
  }
  a *= u_color.a * u_opacity;
  outColor = vec4(u_color.rgb * a, a);
}
`;

/** Region effects that redraw what is already on screen: censor blur and pixelation. */
export const REGION_FS = `#version 300 es
${COMMON}
in vec2 v_local;
out vec4 outColor;
uniform sampler2D u_tex;
uniform vec2 u_viewport;
uniform vec2 u_size;
uniform float u_px;
uniform float u_opacity;
uniform float u_radius;
uniform int u_ellipse;
uniform int u_pixelate;
uniform float u_block;    // block size in output pixels
void main() {
  vec2 half_ = u_size * 0.5;
  float d = u_ellipse == 1 ? sdEllipse(v_local, half_) : sdRoundBox(v_local, half_, min(u_radius, min(half_.x, half_.y)));
  float a = clamp(0.5 - d * u_px, 0.0, 1.0) * u_opacity;
  vec2 pos = gl_FragCoord.xy;
  if (u_pixelate == 1) pos = (floor(pos / u_block) + 0.5) * u_block;
  vec3 c = texture(u_tex, clamp(pos / u_viewport, 0.0, 1.0)).rgb;
  outColor = vec4(c * a, a);
}
`;

export const COPY_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_tex;
uniform float u_flipY;
uniform float u_mul;
void main() {
  vec2 uv = vec2(v_uv.x, u_flipY > 0.5 ? 1.0 - v_uv.y : v_uv.y);
  outColor = vec4(texture(u_tex, uv).rgb * u_mul, 1.0);
}
`;

export const BLUR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_tex;
uniform vec2 u_dir;      // one texel step
uniform float u_sigma;
void main() {
  vec4 sum = texture(u_tex, v_uv);
  float total = 1.0;
  float s = max(u_sigma, 0.5);
  for (int i = 1; i <= 16; i++) {
    float fi = float(i);
    float w = exp(-0.5 * fi * fi / (s * s));
    sum += (texture(u_tex, v_uv + u_dir * fi) + texture(u_tex, v_uv - u_dir * fi)) * w;
    total += 2.0 * w;
  }
  outColor = sum / total;
}
`;

export const TRANSITION_FS = `#version 300 es
${COMMON}
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform int u_type;
uniform float u_p;
uniform float u_aspect;
uniform float u_seed;

vec3 A(vec2 uv) { return texture(u_from, clamp(uv, 0.0, 1.0)).rgb; }
vec3 B(vec2 uv) { return texture(u_to, clamp(uv, 0.0, 1.0)).rgb; }

vec2 zoom(vec2 uv, float s) { return (uv - 0.5) / s + 0.5; }
vec2 rotateAbout(vec2 uv, float a, float s) {
  vec2 p = (uv - 0.5) * vec2(u_aspect, 1.0);
  float c = cos(a), n = sin(a);
  p = vec2(c * p.x - n * p.y, n * p.x + c * p.y) / s;
  return p / vec2(u_aspect, 1.0) + 0.5;
}

void main() {
  vec2 uv = v_uv;
  float p = u_p;
  float e = p * p * (3.0 - 2.0 * p);
  float soft = 0.012;
  vec3 c;
  if (u_type == 0) {
    c = mix(A(uv), B(uv), p);
  } else if (u_type == 1) {
    c = p < 0.5 ? A(uv) * (1.0 - 2.0 * p) : B(uv) * (2.0 * p - 1.0);
  } else if (u_type == 2) {
    c = p < 0.5 ? mix(A(uv), vec3(1.0), 2.0 * p) : mix(vec3(1.0), B(uv), 2.0 * p - 1.0);
  } else if (u_type == 3) {
    float f = 1.0 - abs(2.0 * p - 1.0);
    c = (p < 0.5 ? A(uv) : B(uv)) + vec3(f * f);
  } else if (u_type == 4) {
    float edge = 1.0 - e * (1.0 + 2.0 * soft) + soft;
    c = mix(A(uv), B(uv), smoothstep(edge - soft, edge + soft, uv.x));
  } else if (u_type == 5) {
    float edge = e * (1.0 + 2.0 * soft) - soft;
    c = mix(B(uv), A(uv), smoothstep(edge - soft, edge + soft, uv.x));
  } else if (u_type == 6) {
    float edge = 1.0 - e * (1.0 + 2.0 * soft) + soft;
    c = mix(A(uv), B(uv), smoothstep(edge - soft, edge + soft, uv.y));
  } else if (u_type == 7) {
    float edge = e * (1.0 + 2.0 * soft) - soft;
    c = mix(B(uv), A(uv), smoothstep(edge - soft, edge + soft, uv.y));
  } else if (u_type == 8) {
    c = uv.x < 1.0 - e ? A(uv + vec2(e, 0.0)) : B(uv - vec2(1.0 - e, 0.0));
  } else if (u_type == 9) {
    c = uv.x > e ? A(uv - vec2(e, 0.0)) : B(uv + vec2(1.0 - e, 0.0));
  } else if (u_type == 10) {
    c = uv.y < 1.0 - e ? A(uv + vec2(0.0, e)) : B(uv - vec2(0.0, 1.0 - e));
  } else if (u_type == 11) {
    c = uv.y > e ? A(uv - vec2(0.0, e)) : B(uv + vec2(0.0, 1.0 - e));
  } else if (u_type == 12) {
    c = mix(A(zoom(uv, 1.0 + e * 0.7)), B(zoom(uv, 0.6 + 0.4 * e)), smoothstep(0.3, 0.7, p));
  } else if (u_type == 13) {
    c = mix(A(zoom(uv, 1.0 - e * 0.35)), B(zoom(uv, 1.7 - 0.7 * e)), smoothstep(0.3, 0.7, p));
  } else if (u_type == 14) {
    float d = length((uv - 0.5) * vec2(u_aspect, 1.0));
    float r = e * (length(vec2(u_aspect, 1.0)) * 0.5 + 2.0 * soft) - soft;
    c = mix(B(uv), A(uv), smoothstep(r - soft, r + soft, d));
  } else if (u_type == 15) {
    float radius = sin(p * 3.14159265) * 0.05;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 32; i++) {
      float fi = float(i);
      float r = sqrt((fi + 0.5) / 32.0) * radius;
      float a = fi * 2.399963;
      vec2 o = vec2(cos(a) / u_aspect, sin(a)) * r;
      sum += mix(A(uv + o), B(uv + o), smoothstep(0.3, 0.7, p));
    }
    c = sum / 32.0;
  } else if (u_type == 16) {
    c = p < 0.5 ? A(rotateAbout(uv, e * 3.14159265, 1.0 - e)) : B(rotateAbout(uv, (e - 1.0) * 3.14159265, e));
  } else {
    float tick = floor(p * 12.0) + u_seed;
    float band = floor(uv.y * 14.0 + tick);
    float strength = 1.0 - abs(2.0 * p - 1.0);
    float off = (hash(vec2(band, tick)) - 0.5) * 0.3 * strength;
    bool second = hash(vec2(band * 1.7, tick)) < p;
    vec2 q = uv + vec2(off, 0.0);
    float s = 0.02 * strength;
    c = second ? vec3(B(q + vec2(s, 0.0)).r, B(q).g, B(q - vec2(s, 0.0)).b)
               : vec3(A(q + vec2(s, 0.0)).r, A(q).g, A(q - vec2(s, 0.0)).b);
  }
  outColor = vec4(c, 1.0);
}
`;
