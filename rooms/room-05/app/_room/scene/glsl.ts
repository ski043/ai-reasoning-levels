/** GLSL shared by the room and the sea. Distances are metres, Y is up, the window faces -Z. */

export const GLASS_Z = -5.86;
export const WINDOW = { y: 2.35, r: 1.885 };

export const NOISE = /* glsl */ `
uniform sampler2D uNoise, uCaustic;
uniform float uTime;
vec4 nz(vec2 p){ return texture2D(uNoise, p); }
float caustic(vec2 p){
  float a = texture2D(uCaustic, p * .31 + vec2(uTime * .013, uTime * .009)).r;
  float b = texture2D(uCaustic, p * .27 - vec2(uTime * .011, uTime * -.012)).r;
  return min(a, b);
}
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

/** Water, air and light outside the window. `uW` is the height of the sea surface. */
export const SEA = /* glsl */ `
uniform float uW, uSpill, uSea, uAir;
uniform vec3 uMoonDir;
const float GZ = ${GLASS_Z.toFixed(2)};
vec3 waterColor(vec3 dir){
  float up = clamp(dir.y * .5 + .5, 0., 1.);
  return mix(vec3(.0012, .010, .026), vec3(.012, .175, .29), pow(up, 2.3)) * uSea;
}
vec3 medium(vec3 col, vec3 P, vec3 C){
  vec3 D = P - C;
  float t = C.z > GZ ? clamp((GZ - C.z) / min(D.z, -.001), 0., 1.) : 0.;
  vec3 E = C + D * t;
  float d = length(P - E), lo = min(E.y, P.y), hi = max(E.y, P.y);
  float f = clamp((uW - lo) / max(hi - lo, .02), 0., 1.);
  vec3 tr = exp(-d * f * vec3(.088, .034, .026));
  col = col * tr + waterColor(normalize(D)) * (1. - tr);
  float haze = (1. - exp(-d * (1. - f) * .0036)) * uAir;
  return mix(col, vec3(.013, .021, .046), haze);
}
/** Lamps burn through murky water better than walls do. */
vec3 beacon(vec3 col, vec3 P, vec3 C){
  float d = length(P - C) * smoothstep(-1., 1., uW - P.y);
  return col * exp(-d * vec3(.016, .019, .024));
}
vec3 lightSea(vec3 alb, vec3 N, vec3 P, vec3 C, float gloss){
  float under = smoothstep(-.35, .35, uW - P.y), depth = max(uW - P.y, 0.);
  float c = caustic(P.xz * .42 + N.xz * .3);
  vec3 L = under * uSea * (mix(vec3(.006, .035, .06), vec3(.09, .36, .5), N.y * .5 + .5) + vec3(.3, .75, .9) * c * (N.y * .5 + .5) * (.35 + 2.2 * exp(-depth * .12)));
  float ml = max(dot(N, uMoonDir), 0.);
  L += (1. - under) * uAir * (ml * vec3(.62, .74, 1.) * 1.05 + vec3(.028, .038, .068) * (N.y * .4 + .8));
  vec3 toW = vec3(0., ${WINDOW.y}, GZ) - P;
  float d2 = dot(toW, toW), dl = sqrt(d2);
  L += uSpill * vec3(1., .56, .33) * max(dot(N, toW / dl) * .65 + .35, 0.) * clamp(toW.z / dl, 0., 1.) * 9. / (d2 + 7.);
  vec3 col = alb * L;
  vec3 V = normalize(C - P), H = normalize(V + uMoonDir);
  col += (1. - under) * uAir * gloss * vec3(.7, .82, 1.) * pow(max(dot(N, H), 0.), 60.) * 1.6 * step(0.001, ml);
  return col;
}
`;
