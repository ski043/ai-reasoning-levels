import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import type { SuiteUniforms } from "./interior";

export function cabinMirror() {
  const mirror = new Reflector(new THREE.CircleGeometry(0.694, 72), {
    color: 0xb9b0a6,
    clipBias: 0.001,
    textureWidth: 1280,
    textureHeight: 800,
    multisample: 0,
  });
  mirror.rotation.y = Math.PI;
  mirror.position.set(2.55, 2.073, 3.993);
  return mirror;
}

// A soft local glow in front of the glass shades. Depth testing keeps the
// illumination inside the room when a piece of furniture blocks the view.
export function lampGlows(uniforms: SuiteUniforms) {
  const lights = new THREE.Group();
  const points = [
    [-3.379, 1.23, -2.194, 1.63],
    [-3.379, 1.23, 1.664, 1.63],
    [2.422, 2.009, -1.797, 1.94],
    [-1.17, 1.9, 3.957, 1.31],
    [1.17, 1.9, 3.957, 1.31],
    [0, 3.433, 0.44, 2.18],
    [3.456, 1.368, 0.844, 1.32],
  ];
  const quad = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    vertexShader: /* glsl */ `
      varying vec2 st;
      void main() {
        st=uv-.5;
        float scale=length(modelMatrix[0].xyz);
        vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
        float f=max(0.,1.-scale*.186/max(.01,-p.z));
        p.xyz+=vec3(position.xy*scale*f,scale*.205);
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 st;
      uniform float lights,bloom;
      void main() {
        float r=length(st);
        float a=(.085*exp(-r*r*14.)+.183*exp(-r*r*47.))*(1.-smoothstep(.25,.49,r));
        gl_FragColor=vec4(1.,.63,.266,a*lights*(1.-bloom));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (const [x, y, z, size] of points) {
    const sheet = new THREE.Mesh(quad, mat);
    sheet.position.set(x, y, z);
    sheet.scale.setScalar(size);
    sheet.renderOrder = 11;
    lights.add(sheet);
  }
  return lights;
}

function enamel(uniforms: SuiteUniforms, kind: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, kind: { value: kind } },
    vertexShader: /* glsl */ `
      varying vec3 n,p;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        n=mat3(modelMatrix)*normal;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 n,p;
      uniform float kind,lights,clock,bloom;
      void main(){
        vec3 N=normalize(n);
        vec3 V=normalize(cameraPosition-p);
        vec3 r=reflect(-V,N);
        float rim=pow(1.-max(0.,dot(N,V)),3.);
        float w=lights*(1.-bloom*.8);
        float s=pow(max(0.,dot(r,normalize(vec3(.75,.94,-.78)))),15.);
        float env=smoothstep(.71,.78,-r.z)*(.5+.5*abs(r.y));
        vec3 c;
        if(kind<.5) {
          float a=sin(12.*r.y+3.*r.x);
          c=vec3(.94,.615,.242)*(.62+a*.24+.14*r.y)*(.29+.71*w);
        }else if(kind<1.5){
          c=vec3(1.,.926,.728)*(.771+.226*N.y)*(.42+.58*w);
        }else{
          float t=.5+.5*sin(2.63*clock);
          c=vec3(.846+.079*t,.015,.008)*(.91+.19*N.y)+vec3(.136,.077,.045)*t;
          c+=vec3(.152,.066,.034)*pow(max(0.,dot(N,V)),7.);
        }
        c+=vec3(.941,.885,.711)*s*(.43+.51*w);
        c+=vec3(.415,.834,1.)*(env*.53+rim*.36);
        gl_FragColor=vec4(c,1.);
      }
    `,
  });
}

export function instruments(uniforms: SuiteUniforms) {
  const panel = new THREE.Group();
  panel.position.set(1.32, 0.638, -0.113);
  panel.rotation.y = -0.241;
  const controls = new THREE.Group();
  controls.position.set(0.055, 0, 0.19);
  panel.add(controls);

  const lacquer = enamel(uniforms, 2);
  const red = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        [0.001, 0.0],
        [0.069, 0.0],
        [0.074, 0.008],
        [0.074, 0.042],
        [0.071, 0.055],
        [0.062, 0.063],
        [0.043, 0.067],
        [0, 0.069],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
      52,
    ),
    lacquer,
  );
  red.position.set(0.092, 0.143, 0);
  controls.add(red);

  const toggle = new THREE.Group();
  toggle.position.set(-0.106, 0.142, 0);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.018, 0.112, 18), enamel(uniforms, 0));
  stem.position.y = 0.051;
  const knob = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        [0, 0],
        [0.017, 0],
        [0.022, 0.005],
        [0.031, 0.053],
        [0.03, 0.069],
        [0.023, 0.078],
        [0, 0.082],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
      32,
    ),
    enamel(uniforms, 1),
  );
  knob.position.y = 0.064;
  toggle.add(stem, knob);
  controls.add(toggle);

  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.36),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms },
      vertexShader: /* glsl */ `
      varying vec2 st;
      void main(){
        st=uv-.5;
        vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
        p.xy+=position.xy;
        p.z+=.068;
        gl_Position=projectionMatrix*p;
      }
    `,
      fragmentShader: /* glsl */ `
      uniform float clock;
      varying vec2 st;
      void main() {
        float k=dot(st,st);
        float a=exp(-24.*k)*(.246+.134*sin(clock*2.63));
        gl_FragColor=vec4(1.,.068,.022,a);
      }
    `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.position.set(0.092, 0.189, 0);
  glow.renderOrder = 10;
  controls.add(glow);

  return {
    panel,
    red,
    knob,
    update(light: number, pressed: number) {
      toggle.rotation.x = 0.69 - light * 1.38;
      red.position.y = 0.143 - 0.043 * pressed;
      glow.position.y = red.position.y + 0.046;
    },
  };
}
