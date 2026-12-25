import * as THREE from "three";
import type { RoomUniforms } from "./interior";
import { randomStream } from "./random";

export function kindle(scene: THREE.Scene, uniforms: RoomUniforms) {
  const rng = randomStream(72);
  const fire = new THREE.Group();
  fire.position.set(2.561, 0, 2.854);
  fire.rotation.y = -Math.PI / 2;
  const geo = new THREE.InstancedBufferGeometry();
  const source = new THREE.SphereGeometry(1, 9, 14);
  geo.setIndex(source.index);
  geo.setAttribute("position", source.attributes.position);
  const seeds: number[] = [];
  for (let i = 0; i < 33; i++)
    seeds.push(rng(-0.368, 0.368), rng(0.19, 0.335), rng(0.276, 0.671), rng(0, 100));
  geo.setAttribute(
    "seed",
    new THREE.InstancedBufferAttribute(new THREE.Float32BufferAttribute(seeds, 4).array, 4),
  );
  geo.instanceCount = seeds.length / 4;
  const flame = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float clockTime;
      varying float f;
      varying float heat;
      void main(){
        float t=clockTime*4.8+seed.w;
        f=position.y*.5+.5;
        float r=seed.z*.136*(1.2-f);
        vec3 p=vec3(seed.x,.336,seed.y);
        p+=vec3(position.x*r,seed.z*f*(.697+.172*sin(t)+.129*cos(2.473*t)),position.z*r);
        p.x+=f*.048*sin(t+f*3.)+.034*f*sin(.48*t+f*9.);
        p.z+=f*.038*cos(t+6.*f);
        heat=.804+.18*sin(t*.7);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float f;
      varying float heat;
      void main(){
        vec3 c=mix(vec3(1.,.895,.188),vec3(1.,.174,.014),smoothstep(.19,.74,f));
        gl_FragColor=vec4(c,heat*(.158+.8*(1.-f)));
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, flame);
  mesh.renderOrder = 3;
  fire.add(mesh);
  scene.add(fire);
}
