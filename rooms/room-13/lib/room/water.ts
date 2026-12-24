/** Shader code shared by everything outside the window: 3,812 metres of water. */
import type { Uniforms } from "./shared";

export const waterUniforms = (u: Uniforms) => ({
  uTime: u.uTime,
  uFlood: u.uFlood,
  uEyeLight: u.uEyeLight,
  uEyePos: u.uEyePos,
  uEyeColor: u.uEyeColor,
  uBio: u.uBio,
  uSway: u.uSway,
  uWave: u.uWave,
});

export const NOISE_GLSL = /* glsl */ `
float hash31( vec3 p ) {
  p = fract( p * 0.3183099 + vec3( 0.11, 0.17, 0.13 ) );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float noise3( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( hash31( i ), hash31( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash31( i + vec3( 0, 1, 0 ) ), hash31( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( hash31( i + vec3( 0, 0, 1 ) ), hash31( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash31( i + vec3( 0, 1, 1 ) ), hash31( i + 1.0 ), f.x ), f.y ),
    f.z );
}
float fbm3( vec3 p ) {
  return 0.5 * noise3( p ) + 0.27 * noise3( p * 2.03 + 5.1 ) + 0.15 * noise3( p * 4.01 + 9.7 ) + 0.08 * noise3( p * 8.3 + 2.3 );
}
`;

export const WATER_GLSL = /* glsl */ `
uniform float uTime;
uniform float uFlood;
uniform float uEyeLight;
uniform vec3 uEyePos;
uniform vec3 uEyeColor;

vec3 waterColour( vec3 dir ) {
  vec3 colour = mix( vec3( 0.0010, 0.0056, 0.0115 ), vec3( 0.0032, 0.030, 0.052 ), smoothstep( -0.35, 0.14, dir.y ) );
  return mix( colour, vec3( 0.011, 0.088, 0.132 ), smoothstep( 0.14, 0.95, dir.y ) );
}

/** The hotel's floodlight, fixed above the window and aimed at the hill. */
vec3 floodLight( vec3 p, vec3 n ) {
  vec3 toLamp = vec3( 0.0, 6.6, -4.4 ) - p;
  float d = length( toLamp );
  vec3 l = toLamp / d;
  float cone = smoothstep( 0.62, 0.95, dot( -l, normalize( vec3( -0.1, -0.36, -0.93 ) ) ) );
  return vec3( 0.72, 0.9, 1.0 ) * uFlood * ( 0.18 + 0.82 * cone ) / ( 1.0 + d * d * 0.0048 ) * max( dot( n, l ) * 0.75 + 0.25, 0.0 );
}

/** Gold light spilling from the open eye. */
vec3 eyeLight( vec3 p, vec3 n ) {
  vec3 to = uEyePos - p;
  float d = length( to );
  return uEyeColor * uEyeLight * max( dot( n, to / d ) * 0.78 + 0.22, 0.0 ) * 16.0 / ( 5.0 + d * d );
}

/** Water between the camera and a point: red goes first, then everything. */
vec3 throughWater( vec3 colour, vec3 world ) {
  vec3 ray = world - cameraPosition;
  float dist = length( ray );
  float far = max( dist - 4.0, 0.0 );
  vec3 dir = ray / dist;
  return colour * exp( -far * vec3( 0.075, 0.040, 0.031 ) ) + waterColour( dir ) * ( 1.0 - exp( -far * 0.042 ) );
}
`;
