import { AdditiveBlending, BackSide, CylinderGeometry, FrontSide, Group, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { GLSL_NOISE, GLSL_UNIFORMS, LENS, world } from "./world";

/**
 * The great lens. The prisms are not modelled: each pixel works out which prism
 * of the Fresnel panel it is on, tilts its face accordingly, and follows the ray
 * through the glass, once per colour, to see whether it finds the lamp.
 */
const LENS_SHADER = /* glsl */ `
${GLSL_UNIFORMS}${GLSL_NOISE}
uniform float uFace;
varying vec3 vL, vEye;

const float R = .592;

/** Tilted face of the prism at p, and how close we are to its edge. */
vec3 prism(vec3 p, out float edge, out float ring) {
  float a = atan(p.x, p.z);
  vec3 radial = vec3(sin(a), 0., cos(a)), side = vec3(cos(a), 0., -sin(a));
  if (abs(p.y) < .395) {
    // Four bull's-eye panels: rings round the middle of each.
    float quarter = 1.5707963;
    float q = (fract(a / quarter + .5) - .5) * quarter;
    vec2 s = vec2(q * R, p.y);
    float rho = length(s);
    if (rho < .105) { edge = smoothstep(.092, .105, rho); ring = 0.; vec2 n = -s * 2.4; return normalize(radial - side * n.x - vec3(0., n.y, 0.)); }
    float pitch = .0365;
    float k = (rho - .105) / pitch, f = fract(k);
    edge = smoothstep(.12, 0., min(f, 1. - f)); ring = floor(k) + 1.;
    float slope = .22 + ring * .052;
    vec2 dir = s / rho * slope * (f < .82 ? 1. : -1.6);
    return normalize(radial + side * dir.x + vec3(0., dir.y, 0.));
  }
  // Above and below: catadioptric prisms, stacked like roof slates.
  float y = abs(p.y) - .395, pitch = .046;
  float k = y / pitch, f = fract(k);
  edge = smoothstep(.10, 0., min(f, 1. - f)); ring = floor(k) + 20.;
  float slope = (.55 + floor(k) * .09) * (f < .7 ? 1. : -1.2);
  return normalize(radial + vec3(0., sign(p.y) * slope, 0.));
}

/** Light from the lamp found along a ray inside the lens: a slim bright filament in a wide warm glow. */
float findLamp(vec3 p, vec3 d) {
  float t = max(-dot(p, d), 0.);
  vec3 c = p + d * t;
  float axial = max(abs(c.y) - .09, 0.);
  float q = dot(c.xz, c.xz) + axial * axial;
  return exp(-q * 520.) * 9. + exp(-q * 46.) * .95 + exp(-q * 7.) * .16;
}

void main() {
  vec3 p = vL, d = normalize(vL - vEye);
  float edge, ring;
  vec3 n = prism(p, edge, ring);
  vec3 outward = normalize(vec3(p.x, 0., p.z));
  float flip = dot(d, outward) > 0. ? -1. : 1.;
  vec3 nn = n * flip;
  float facing = clamp(-dot(d, nn), 0., 1.);
  float fresnel = .04 + .96 * pow(max(1. - facing, 0.), 5.);
  vec3 lamp;
  for (int c = 0; c < 3; c++) {
    vec3 r = refract(d, nn, 1. / (1.485 + float(c) * .022));
    lamp[c] = findLamp(p, r);
  }
  // Each ring turns its bright side in turn as the lens revolves.
  float glint = .72 + .5 * hash11(ring * 7.3) + .25 * sin(uBeamAngle * 9. + ring * 2.1 + p.y * 14.);
  vec3 warm = vec3(1., .70, .36);
  vec3 c = lamp * warm * uLamp.r * 1.55 * glint;
  c += warm * edge * .16 * uLamp.r * (.4 + fresnel);
  // The bull's-eye flashes when it looks at you.
  float a = atan(p.x, p.z), q = 1.5707963;
  float centre = (floor(a / q + .5)) * q;
  vec3 axis = vec3(sin(centre), 0., cos(centre));
  vec3 toEye = normalize(vEye);
  float flash = pow(max(dot(normalize(vec3(toEye.x, toEye.y * .35, toEye.z)), axis), 0.), 60.) * (uFace > 0. ? 1. : 0.);
  c += vec3(1., .82, .55) * flash * uLamp.r * exp(-pow(length(vec2((fract(a / q + .5) - .5) * q * R, p.y)) * 3.2, 2.)) * 2.6;
  // Unlit glass: water light and sky caught in the prisms.
  vec3 r = reflect(d, nn);
  vec3 cool = uSea * (.30 + .5 * smoothstep(-.3, .7, r.y)) + uSun * (.15 + 1.4 * pow(max(dot(r, uSunDir), 0.), 6.)) * vec3(1., .8, .62);
  c += cool * (fresnel * 1.6 + edge * .30 + .05);
  c += vec3(.35, .75, .7) * .012 * uSea.b * ring;
  float alpha = (.10 + .5 * fresnel + .22 * edge) * (uFace > 0. ? 1. : .8);
  gl_FragColor = vec4(c * (uFace > 0. ? 1. : .55), clamp(alpha, 0., .85));
}`;

const VERTEX = /* glsl */ `
varying vec3 vL, vEye;
void main() {
  vL = position; vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

/** The glass and its halo. Turn the group about Y; bearing 0 aims a bull's-eye at the windows. */
export function makeLens(): Group {
  const group = new Group();
  group.position.copy(LENS);
  const glass = new CylinderGeometry(0.592, 0.592, 1.56, 96, 1, true);
  for (const [side, face, order] of [[BackSide, -1, 20], [FrontSide, 1, 24]] as const) {
    const m = new ShaderMaterial({ uniforms: { ...world, uFace: { value: face } }, vertexShader: VERTEX, fragmentShader: LENS_SHADER, side, transparent: true, depthWrite: false, premultipliedAlpha: true });
    m.blending = 5; // CustomBlending: glass dims what is behind it, light only adds
    m.blendSrc = 201;
    m.blendDst = 205;
    const mesh = new Mesh(glass, m);
    mesh.renderOrder = order;
    group.add(mesh);
  }
  return group;
}

/** A soft bloom of light in the air round the lamp, always facing the eye. */
export function makeHalo(): Mesh {
  const m = new ShaderMaterial({
    uniforms: world,
    vertexShader: /* glsl */ `varying vec2 vQ; void main() { vQ = position.xy; vec4 c = viewMatrix * vec4(0., 3.36, 0., 1.); c.xy += position.xy * 2.6; gl_Position = projectionMatrix * c; }`,
    fragmentShader: /* glsl */ `${GLSL_UNIFORMS} varying vec2 vQ; void main() { float r = length(vQ) * 2.; float g = exp(-r * r * 5.) * .10 + exp(-r * r * 26.) * .16; gl_FragColor = vec4(vec3(1., .64, .30) * g * uLamp.r * smoothstep(1., .6, r), 1.); }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const mesh = new Mesh(new PlaneGeometry(1, 1), m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  return mesh;
}
