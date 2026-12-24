import * as T from "three";
import { mesh, group, tau, seed, V, surface, glow } from "./craft";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const vert = `
  uniform float time;
  varying vec3 local;
  varying vec2 tex;
  varying float rim;
  void main(){
    tex=uv;
    local=position;
    vec3 p=position;
    float phase=time*3.35;
    float lag=min(0.,p.y)*2.85;
    float pulse=sin(phase+lag);
    float b=smoothstep(-1.4,0.,p.y);
    p.y+=.082*pulse+.11*p.y*(1.-sin(phase))*.5;
    p.xz*=1.+.16*mix(cos(lag+phase),pulse,b);
    p.x+=.15*(1.-b)*sin(phase*.77+lag);
    p.z+=.08*(1.-b)*cos(phase*.9+lag);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    rim=pow(1.-abs(dot(normalize(-mv.xyz),normalize(normalMatrix*normal))),1.72);
    gl_Position=projectionMatrix*mv;
  }
`;
const frag = `
  uniform vec3 tint;
  uniform float time,alpha;
  varying vec3 local;
  varying vec2 tex;
  varying float rim;
  void main(){
    float a=atan(local.x,local.z);
    float l=length(local.xz);
    float wave=.5+.5*cos(a*16.+l*4.+sin(time+local.y*10.));
    float veil=smoothstep(-.055,.021,local.y);
    float stripes=pow(wave,13.);
    float spots=pow(.5+.5*sin(a*31.+sin(l*21.)),9.)*pow(.5+.5*sin(l*51.-a*3.),6.);
    float bell=.24+.48*rim+.27*stripes+.76*spots;
    bell+=.46*smoothstep(.41,.47,l)+.55*smoothstep(.27,.4,local.y);
    float cords=.5+.3*sin(13.*local.y+time*4.+a)+.35*rim;
    float lum=mix(cords,bell,veil);
    vec3 col=mix(tint,vec3(.92,.98,1.),smoothstep(.51,1.41,lum));
    float fade=smoothstep(-1.92,-.49,local.y);
    gl_FragColor=vec4(col,lum*fade*alpha);
  }
`;

// A pulse travels down the bell, through the oral arms, then along the fine tendrils.
function jelly() {
  const shapes: T.BufferGeometry[] = [];
  const bell = surface(64, 20, (u, v) => {
    const a = tau * u,
      t = v * 1.71;
    const r = 0.482 * Math.sin(t) * (1 + 0.042 * Math.sin(12 * a) * v + 0.02 * Math.cos(5 * a) * v);
    return V(r * Math.sin(a), 0.374 * Math.cos(t) + 0.086 + 0.027 * Math.sin(8 * a) * v, r * Math.cos(a));
  });
  shapes.push(bell);
  for (let i = 0; i < 12; i++) {
    const phase = (i / 12) * tau;
    const pts = Array.from({ length: 24 }, (_, j) => {
      const t = j / 23,
        a = phase + t * 0.77 + 0.083 * Math.sin(t * 8 + phase),
        r = 0.15 + 0.22 * Math.cos(t * 1.53) + 0.047 * Math.sin(t * 11 + phase);
      return V(r * Math.sin(a), 0.067 - t * (1.48 + 0.43 * Math.sin(phase * 3)), r * Math.cos(a));
    });
    shapes.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 23, 0.0055, 4));
  }
  for (let i = 0; i < 5; i++) {
    shapes.push(
      surface(4, 37, (u, t) => {
        const a = (i * tau) / 5 + 4.4 * t + 0.23 * Math.sin(16 * t);
        const r = 0.103 + 0.046 * Math.sin(14 * t + i) + (0.14 * u - 0.064) * (1 - t * 0.69);
        return V(r * Math.cos(a), 0.074 - 1.21 * t + 0.046 * u * Math.sin(t * 46 + i), r * Math.sin(a));
      }),
    );
  }
  const shape = mergeGeometries(shapes);
  shapes.forEach((g) => g.dispose());
  return shape;
}

export function lanterns(scene: T.Scene, halo: T.Texture) {
  const p = group(scene);
  const shape = jelly();
  const rng = seed(491);
  const hues = [0x57dcff, 0xff63b6, 0x68fff1, 0xc882ff, 0xff9796];
  const swimmers = Array.from({ length: 39 }, (_, i) => {
    const h = hues[i % hues.length];
    const color = new T.Color(h);
    const mat = new T.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      side: T.DoubleSide,
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      uniforms: { time: { value: 0 }, tint: { value: color }, alpha: { value: 0 } },
    });
    mat.forceSinglePass = true;
    const body = mesh(p, shape, mat);
    const aura = glow(body, halo, 0, 0.16, 0, 3.68, h, 0.47);
    const s = rng() * 0.64 + 0.39;
    const home = V(rng() * 15 - 7.5, -1.4, -5.03 - rng() * 6);
    let delay = rng() * 7.4 - 0.6;
    if (i < 7) {
      // Seven visitors cross the glass and float through the suite.
      home.set(
        ...([
          [-0.11, 0.05, -2.26],
          [2.23, 0.14, -0.68],
          [-2.28, 0.13, -2.42],
          [0.73, 0.07, 1.07],
          [-1.67, 1.36, 1.33],
          [3.42, 0.1, 3.12],
          [-0.15, 0.1, 5.88],
        ][i] as [number, number, number]),
      );
      delay = [0.44, 0.21, 1.82, 4.67, 5.69, 1.06, 0.92][i];
    } else if (i >= 35) {
      home.set(-3.65 + (i - 35) * 2.25, 0.08, 4.34 + rng() * 0.38);
      delay = rng() * 3.94;
    } else if (i >= 29) {
      home.set(7.2 + rng() * 2, -0.92, 4.4 - rng() * 8);
      delay = rng() * 6 - 1;
    }
    const size = i === 0 ? 1.17 : i < 7 ? s * 0.9 : s * 1.31;
    const speed = i < 7 ? 0.541 + rng() * 0.14 : 0.72 + rng() * 0.45;
    return (time: number, fade: number) => {
      const t = time - delay;
      body.visible = t >= 0 && t < 12;
      if (!body.visible) return;
      const phase = t * 3.35 + i;
      const y = home.y + t * speed - 0.074 * Math.cos(phase);
      const sky = i < 7 ? 5.14 : 10.1;
      const appear =
        T.MathUtils.smoothstep(y, home.y, home.y + 0.77) * T.MathUtils.smoothstep(sky - y, 0, 1.1) * fade;
      body.scale.setScalar(size * (0.5 + 0.5 * appear));
      body.position.set(home.x + 0.55 * Math.sin(t * 0.7 + i), y, home.z + 0.31 * Math.sin(i + t * 0.6));
      body.rotation.set(0.12 * Math.sin(t + i), 0.27 * t, 0.22 * Math.cos(0.89 * t + i));
      mat.uniforms.time.value = t + i;
      mat.uniforms.alpha.value = appear * 0.51;
      aura.material.opacity = appear * 0.21;
    };
  });
  const magenta = new T.PointLight(0xff2cab, 0, 6),
    cyan = new T.PointLight(0x28e9ff, 0, 6);
  scene.add(magenta, cyan);
  return (t: number, fade: number) => {
    p.visible = t >= 0;
    magenta.intensity = 6.8 * fade;
    cyan.intensity = 8 * fade;
    if (!p.visible) return;
    magenta.position.set(
      1.7 * Math.sin(0.92 * t),
      1.78 + 0.54 * Math.sin(1.44 * t),
      0.1 + 1.28 * Math.cos(0.86 * t),
    );
    cyan.position.set(-1.71 * Math.sin(0.92 * t), 2.01 - 0.43 * Math.sin(t), 0.88 - 2.39 * Math.cos(0.86 * t));
    for (const animate of swimmers) animate(t, fade);
  };
}
