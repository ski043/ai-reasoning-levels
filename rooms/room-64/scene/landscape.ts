import * as T from "three";
import { procession } from "./koi";
import { branches } from "./botanics";
import { fireworks, floatLights, snow } from "./festival";
import { village, WATER } from "./village";
import type { Assets, RoomUniforms } from "./assets";

export function landscape(
  scene: T.Scene,
  inn: T.Group,
  assets: Assets,
  uniforms: RoomUniforms,
  boom: (x: number, size: number) => void,
  lowPower: boolean
) {
  const panorama = new T.Mesh(
    new T.SphereGeometry(385, 48, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { painting: { value: assets.sky }, ...uniforms },
      vertexShader: `
      varying vec3 ray;
      void main() {
        ray=position;
        gl_Position = projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
      }`,
      fragmentShader: `
      varying vec3 ray;
      uniform sampler2D painting;
      uniform vec3 flash;
      void main(){
        vec3 d=normalize(ray);
        vec2 coords=vec2(atan(d.x,-d.z)/6.2831853+.5,(degrees(asin(d.y))+12.5)/67.5);
        vec3 sky=texture2D(painting,coords).rgb;
        sky=mix(sky,vec3(.02,.045,.13),smoothstep(.98,1.2,coords.y));
        gl_FragColor=vec4(sky+flash*.1,1.);
      }`,
    })
  );
  panorama.frustumCulled = false;
  panorama.renderOrder = -100;
  const outdoors = new T.Group();
  scene.add(outdoors);
  const scenery = new T.Group();
  outdoors.add(scenery);
  scenery.add(panorama);
  village(scenery, uniforms, lowPower);
  floatLights(outdoors, uniforms, lowPower);
  snow(outdoors, uniforms, lowPower);
  branches(inn, scenery, uniforms, lowPower);
  const koi = procession(outdoors, uniforms);
  const fire = fireworks(outdoors, uniforms, boom);

  const mirror = new T.PerspectiveCamera();
  const target = new T.WebGLRenderTarget(lowPower ? 384 : 960, lowPower ? 216 : 540, {
    depthBuffer: true,
    stencilBuffer: false,
  });
  const lake = new T.Mesh(
    new T.CircleGeometry(169, 128),
    new T.ShaderMaterial({
      uniforms: { ...uniforms, reflected: { value: target.texture } },
      vertexShader: `
      varying vec4 vClip;
      varying vec3 vWorld;
      void main(){
        vWorld=(modelMatrix*vec4(position,1.)).xyz;
        vClip=projectionMatrix*viewMatrix*vec4(vWorld,1.);
        gl_Position=vClip;
      }`,
      fragmentShader: `
      varying vec4 vClip;
      varying vec3 vWorld;
      uniform sampler2D reflected;
      uniform float clock;
      float wave(vec2 p, float t) {
        return .36*sin(p.x*3.1+p.y*16.+sin(p.x*1.04+p.y*.92+t)*2.1+t)
          + .24*sin(-p.x*7.18+p.y*36.-1.3*t)
          + .45*sin(p.x*1.244-p.y*9.5+sin(p.y*3.45+3.1*t)+1.7*t)
          + .23*cos(p.x*3.5-p.y*4.2+.83*t);
      }
      void main(){
        vec2 st=vClip.xy/vClip.w*.5+.5;
        st.y=1.-st.y;
        float d=distance(cameraPosition,vWorld);
        vec2 p=vWorld.xz;
        // As water recedes, filter ripples smaller than a pixel before
        // perturbing the reflected skyline.
        float footprint=length(fwidth(p));
        float b=wave(p*.481+14.,clock*.97);
        float a=mix(.73*b,wave(p,clock*.69),1.-smoothstep(.097,.56,footprint));
        a*=1.-.537*smoothstep(.32,1.57,footprint);
        vec2 drift=vec2(.006*b,.035*a+.008*b)*clamp(27./d,.36,1.);
        vec2 uv=clamp(st+drift,.001,.999);
        vec3 r=texture2D(reflected,uv).rgb*.58+texture2D(reflected,clamp(uv+vec2(.0011,a*.008),.001,.999)).rgb*.42;
        float pearl=smoothstep(.71,1.23,a*b);
        vec3 water=mix(vec3(.019,.062,.133),r*vec3(.79,.85,.96),.60+.13*a);
        water+=vec3(.14,.19,.3)*pearl+vec3(.018,.027,.058)*a;
        float light=smoothstep(.51,1.,r.r);
        water+=light*r*.33;
        gl_FragColor=vec4(water,1.);
      }`,
    })
  );
  lake.rotation.x = -Math.PI / 2;
  lake.position.y = WATER;
  lake.name = "The lake";
  scene.add(lake);
  // Reflect the outside layer only. The mirrored camera sees the whole animated skyline.
  outdoors.traverse((o) => o.layers.set(1));
  mirror.layers.set(1);
  if (lowPower) {
    scenery.traverse((o) => o.layers.set(3));
    mirror.layers.set(3);
  }
  let lastUpdate = -1;
  const lastPose = new T.Vector3();
  const update = (renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, show: number, deck: boolean) => {
    fire(show);
    koi(show, deck);
    if (lowPower && lastUpdate >= 0) {
      const delta =
        lastPose.distanceToSquared(camera.position) +
        15 * ((camera.rotation.y - mirror.rotation.y) ** 2 + (camera.rotation.x + mirror.rotation.x) ** 2);
      if (
        (delta < 0.0005 && camera.aspect === mirror.aspect) ||
        (uniforms.clock.value - lastUpdate < 0.25 && delta < 0.87)
      )
        return;
    }
    lastUpdate = uniforms.clock.value;
    lastPose.copy(camera.position);
    mirror.aspect = camera.aspect;
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.position.copy(camera.position);
    mirror.position.y = 2 * WATER - camera.position.y;
    mirror.rotation.set(-camera.rotation.x, camera.rotation.y, -camera.rotation.z, "YXZ");
    renderer.setRenderTarget(target);
    renderer.render(scene, mirror);
    renderer.setRenderTarget(null);
  };
  return { update, dispose: () => target.dispose() };
}
