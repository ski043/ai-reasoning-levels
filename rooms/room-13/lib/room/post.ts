/**
 * The last steps of each frame: shafts of light through the water-lit air,
 * a soft bloom around anything that shines, and the film curve.
 */
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { Uniforms } from "./shared";
import { NOISE_GLSL } from "./water";

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }
`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });

const RAYS = /* glsl */ `
  ${NOISE_GLSL}
  uniform sampler2D uDepth;
  uniform mat4 uUnproject;
  uniform vec3 uEye;
  uniform vec3 uSource;
  uniform vec3 uColour;
  uniform float uSky;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    float depth = texture2D( uDepth, vUv ).x;
    vec4 world = uUnproject * vec4( vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
    vec3 ray = world.xyz / world.w - uEye;
    float len = length( ray );
    vec3 dir = ray / len;
    // the air ends at the walls
    vec3 wall = vec3( dir.x > 0.0 ? 4.3 : -4.3, dir.y > 0.0 ? 4.3 : 0.0, dir.z > 0.0 ? 3.7 : -3.7 );
    vec3 reach = ( wall - uEye ) / dir;
    len = min( len, max( 0.0, min( reach.x, min( reach.y, reach.z ) ) ) );

    const int STEPS = 20;
    float stride = len / float( STEPS );
    float t = stride * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    float great = 0.0;
    float sky = 0.0;
    for ( int i = 0; i < STEPS; i++ ) {
      vec3 p = uEye + dir * t;
      vec3 toSource = uSource - p;
      float k = ( -3.78 - p.z ) / toSource.z;
      if ( k > 0.0 && k < 1.0 ) {
        float inside = smoothstep( 1.02, 0.8, length( ( p.xy + toSource.xy * k - vec2( 0.0, 2.25 ) ) / 1.66 ) );
        float dust = noise3( p * 2.4 + vec3( 0.0, -uTime * 0.05, uTime * 0.028 ) );
        great += inside * ( 0.25 + 1.5 * dust * dust ) * exp( -( p.z + 3.7 ) * 0.3 );
      }
      vec3 toSky = vec3( -2.0, 13.0, 1.3 ) - p;
      float m = ( 4.3 - p.y ) / toSky.y;
      float through = smoothstep( 1.05, 0.65, length( ( p.xz + toSky.xz * m - vec2( -3.0, 0.5 ) ) / 0.62 ) );
      sky += through * ( 0.3 + 1.4 * noise3( p * 3.0 + vec3( uTime * 0.02, -uTime * 0.045, 0.0 ) ) ) * smoothstep( 0.0, 2.5, p.y );
      t += stride;
    }
    gl_FragColor = vec4( ( uColour * great + vec3( 0.2, 0.55, 0.78 ) * sky * uSky ) * stride, 1.0 );
  }
`;

const DOWN = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uTexel;
  uniform float uFirst;
  varying vec2 vUv;
  vec3 tap( vec2 o, inout float total ) {
    vec3 c = min( texture2D( uMap, vUv + o * uTexel ).rgb, vec3( 40.0 ) );
    // on the first step, do not let single bright pixels flicker
    float w = mix( 1.0, 1.0 / ( 1.0 + max( c.r, max( c.g, c.b ) ) ), uFirst );
    total += w;
    return c * w;
  }
  void main() {
    float total = 0.0;
    vec3 sum = tap( vec2( 0.0 ), total ) * 1.0;
    sum += tap( vec2( -1.0, -1.0 ), total ) + tap( vec2( 1.0, -1.0 ), total ) + tap( vec2( -1.0, 1.0 ), total ) + tap( vec2( 1.0, 1.0 ), total );
    gl_FragColor = vec4( sum / total, 1.0 );
  }
`;

const UP = /* glsl */ `
  uniform sampler2D uMap;
  uniform sampler2D uSame;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec3 sum = vec3( 0.0 );
    for ( int x = -1; x <= 1; x++ ) {
      for ( int y = -1; y <= 1; y++ ) {
        float w = ( 2.0 - abs( float( x ) ) ) * ( 2.0 - abs( float( y ) ) ) / 16.0;
        sum += texture2D( uMap, vUv + vec2( x, y ) * uTexel ).rgb * w;
      }
    }
    gl_FragColor = vec4( mix( texture2D( uSame, vUv ).rgb, sum, 0.6 ), 1.0 );
  }
`;

const COMPOSITE = /* glsl */ `
  uniform sampler2D uScene;
  uniform sampler2D uRays;
  uniform sampler2D uBloom;
  uniform vec2 uTexel;
  uniform float uBloomAmount;
  uniform float uFade;
  uniform float uTime;
  uniform vec3 uTint;
  varying vec2 vUv;

  void main() {
    vec3 colour = texture2D( uScene, vUv ).rgb;
    vec3 rays = texture2D( uRays, vUv + uTexel * vec2( 1.2, 0.5 ) ).rgb + texture2D( uRays, vUv + uTexel * vec2( -0.5, 1.2 ) ).rgb
      + texture2D( uRays, vUv + uTexel * vec2( -1.2, -0.5 ) ).rgb + texture2D( uRays, vUv + uTexel * vec2( 0.5, -1.2 ) ).rgb;
    colour += rays * 0.25;
    colour = mix( colour, texture2D( uBloom, vUv ).rgb, uBloomAmount );
    vec2 off = vUv - 0.5;
    colour *= ( 1.0 - dot( off, off ) * 0.5 ) * uTint;
    gl_FragColor = vec4( colour, 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    float luma = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    gl_FragColor.rgb = mix( vec3( luma ), gl_FragColor.rgb, 1.14 );
    gl_FragColor.rgb = gl_FragColor.rgb * gl_FragColor.rgb * ( 3.0 - 2.0 * gl_FragColor.rgb ) * 0.1 + gl_FragColor.rgb * 0.9;
    gl_FragColor.rgb *= uFade;
    gl_FragColor.rgb += ( fract( sin( dot( gl_FragCoord.xy + fract( uTime ) * 61.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 180.0;
  }
`;

const LEVELS = 6;

export type PostSettings = {
  rayColour: THREE.Color;
  raySource: THREE.Vector3;
  sky: number;
  bloom: number;
  fade: number;
  tint: THREE.Color;
};

export function createPost(renderer: THREE.WebGLRenderer, uniforms: Uniforms) {
  const options = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false } as const;
  const main = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(1, 1),
  });
  const rays = new THREE.WebGLRenderTarget(1, 1, options);
  const down = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, options));
  const up = Array.from({ length: LEVELS - 1 }, () => new THREE.WebGLRenderTarget(1, 1, options));
  const quad = new FullScreenQuad();

  const raysPass = pass(RAYS, {
    uDepth: { value: main.depthTexture },
    uUnproject: { value: new THREE.Matrix4() },
    uEye: { value: new THREE.Vector3() },
    uSource: { value: new THREE.Vector3() },
    uColour: { value: new THREE.Color() },
    uSky: { value: 0 },
    uTime: uniforms.uTime,
  });
  const downPass = pass(DOWN, { uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  const upPass = pass(UP, { uMap: { value: null }, uSame: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const composite = pass(COMPOSITE, {
    uScene: { value: main.texture },
    uRays: { value: rays.texture },
    uBloom: { value: up[0].texture },
    uTexel: { value: new THREE.Vector2() },
    uBloomAmount: { value: 0.06 },
    uFade: { value: 1 },
    uTime: uniforms.uTime,
    uTint: { value: new THREE.Color(1, 1, 1) },
  });

  function draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    quad.material = material;
    renderer.setRenderTarget(target);
    quad.render(renderer);
  }

  return {
    setSize(width: number, height: number) {
      main.setSize(width, height);
      const halfW = Math.max(1, width >> 1);
      const halfH = Math.max(1, height >> 1);
      rays.setSize(halfW, halfH);
      composite.uniforms.uTexel.value.set(1 / halfW, 1 / halfH);
      for (let i = 0; i < LEVELS; i++) {
        const w = Math.max(1, width >> (i + 1));
        const h = Math.max(1, height >> (i + 1));
        down[i].setSize(w, h);
        up[i]?.setSize(w, h);
      }
    },
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, settings: PostSettings) {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);

      const r = raysPass.uniforms;
      r.uUnproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      r.uEye.value.copy(camera.position);
      r.uSource.value.copy(settings.raySource);
      r.uColour.value.copy(settings.rayColour);
      r.uSky.value = settings.sky;
      draw(raysPass, rays);

      for (let i = 0; i < LEVELS; i++) {
        const source = i === 0 ? main : down[i - 1];
        downPass.uniforms.uMap.value = source.texture;
        downPass.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
        downPass.uniforms.uFirst.value = i === 0 ? 1 : 0;
        draw(downPass, down[i]);
      }
      for (let i = LEVELS - 2; i >= 0; i--) {
        const smaller = i === LEVELS - 2 ? down[LEVELS - 1] : up[i + 1];
        upPass.uniforms.uMap.value = smaller.texture;
        upPass.uniforms.uSame.value = down[i].texture;
        upPass.uniforms.uTexel.value.set(1 / smaller.width, 1 / smaller.height);
        draw(upPass, up[i]);
      }

      composite.uniforms.uBloomAmount.value = settings.bloom;
      composite.uniforms.uFade.value = settings.fade;
      composite.uniforms.uTint.value.copy(settings.tint);
      draw(composite, null);
    },
    dispose() {
      for (const target of [main, rays, ...down, ...up]) target.dispose();
      for (const material of [raysPass, downPass, upPass, composite]) material.dispose();
      quad.dispose();
    },
  };
}

export type Post = ReturnType<typeof createPost>;
