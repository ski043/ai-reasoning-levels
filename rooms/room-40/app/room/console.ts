import * as THREE from "three";
import type { RoomUniforms } from "./interior";

export function installControls(scene: THREE.Scene, uniforms: RoomUniforms) {
  const panel = new THREE.Group();
  panel.position.set(2.193, 0.918, -0.467);
  panel.rotation.y = -0.67;
  scene.add(panel);
  const makeFinish = (color: number, lit: number) => {
    const hue = new THREE.Color(color);
    return new THREE.ShaderMaterial({
      uniforms: { ...uniforms, paint: { value: hue }, luminous: { value: lit } },
      vertexShader: /* glsl */ `
        varying vec3 n;
        varying vec3 p;
        void main(){
          p=(modelMatrix*vec4(position,1.)).xyz;
          n=mat3(modelMatrix)*normal;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 n;
        varying vec3 p;
        uniform vec3 paint;
        uniform float luminous;
        uniform float lights;
        uniform float clockTime;
        void main(){
          vec3 V=normalize(cameraPosition-p);
          vec3 N=normalize(n), R=reflect(-V,N);
          float up=dot(N,normalize(vec3(-.27,.91,.31)));
          float fresnel=pow(1.-abs(dot(N,V)),3.);
          vec3 tone=paint*(.19+.24*lights+.72*up)*(.37+lights*.65);
          float pulse=.84+.16*sin(clockTime*4.1);
          tone+=paint*luminous*pulse*(.81+.48*up-.27*dot(N,V));
          tone+=vec3(1.,.95,.78)*(lights*.77+.39)*pow(max(0.,dot(R,normalize(vec3(-.61,.62,-.44)))),36.);
          tone+=vec3(.46,.61,.76)*smoothstep(.51,.72,-R.x)*(1.-smoothstep(.14,.21,abs(R.y-.29)))*.49;
          tone+=vec3(1.,.67,.24)*(.1+.75*lights)*fresnel;
          gl_FragColor=vec4(pow(max(tone,vec3(0.)),vec3(.5)),1.);
        }
      `,
    });
  };
  const profile = [
    [0, 0],
    [0.118, 0],
    [0.128, 0.008],
    [0.132, 0.026],
    [0.132, 0.081],
    [0.131, 0.09],
    [0.125, 0.102],
    [0.113, 0.115],
    [0.094, 0.127],
    [0.075, 0.132],
    [0.04, 0.137],
    [0, 0.138],
  ];
  const cap = new THREE.Mesh(
    new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      44,
    ),
    makeFinish(0xff0814, 0.79),
  );
  cap.position.set(-0.192, 0.242, 0);
  panel.add(cap);
  const lever = new THREE.Group();
  lever.position.set(0.196, 0.286, 0);
  panel.add(lever);
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.017, 0.132, 18),
    makeFinish(0xe3a147, 0),
  );
  shaft.position.y = 0.065;
  const handle = new THREE.Mesh(new THREE.SphereGeometry(0.047, 26, 16), makeFinish(0xffedc5, 0.18));
  handle.position.y = 0.127;
  lever.add(shaft, handle);
  const button = panel.localToWorld(new THREE.Vector3(-0.192, 0.336, 0));
  const toggle = panel.localToWorld(new THREE.Vector3(0.196, 0.361, 0));
  function update(pressed: number) {
    cap.position.y = 0.242 - 0.063 * pressed;
    lever.rotation.x = THREE.MathUtils.lerp(0.82, -0.82, uniforms.lights.value);
  }
  update(0);
  return { button, toggle, update };
}

export function addSteam(scene: THREE.Scene, sources: number[][], uniforms: RoomUniforms) {
  const steam = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float clockTime;
      varying vec2 coord;
      void main(){
        coord=uv;
        vec3 p=position;
        p.x+=(.011+.016*uv.y)*sin(uv.y*6.-clockTime*1.5);
        p.z+=.013*sin(uv.y*9.-clockTime);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float clockTime;
      uniform float lights;
      varying vec2 coord;
      void main(){
        float y=coord.y,x=coord.x-.5;
        float a=x+.13*sin(y*11.-clockTime*2.4);
        float b=x+.14*cos(y*9.-clockTime*2.);
        float soft=exp(-a*a*75.)+.76*exp(-b*b*144.);
        gl_FragColor=vec4(1.,.89,.77,.134*soft*pow(1.-y,.77)*(.43+.57*lights));
      }
    `,
  });
  for (const [x, y, z, r] of sources) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r, r * 1.47, 4, 24), steam);
    mesh.position.set(x, y + r * 0.713, z);
    mesh.rotation.y = -0.48;
    scene.add(mesh);
  }
}
