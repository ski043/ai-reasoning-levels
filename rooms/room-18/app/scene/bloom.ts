import * as T from "three";
import { glow, group, mesh, randomSequence, TAU, vec } from "./forms";

export const SHOW_SECONDS = 14;
export function makeBloom(scene: T.Scene, map: T.Texture) {
  const cloud = group(scene);
  const rand = randomSequence(420);
  const time = { value: 0 };
  const bell = new T.SphereGeometry(1, 64, 26, 0, TAU, 0, Math.PI * 0.585);
  const skin = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { time },
    vertexShader: `
      varying vec3 n,v; varying vec2 st;
      void main() {
        st=uv;
        vec3 p=position;
        p.y*=.81;
        p.y+=.07*cos(uv.x*113.097)*(1.-smoothstep(0.,.42,uv.y));
        vec4 w=modelMatrix*vec4(p,1.);
        n=normalize(mat3(modelMatrix)*normal);
        v=normalize(cameraPosition-w.xyz);
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      varying vec3 n,v; varying vec2 st;uniform float time;
      void main(){
        float rim=pow(1.-abs(dot(normalize(n),normalize(v))),2.);
        float stripes=pow(.5+.5*cos(113.097*st.x+sin(st.y*6.+time)*.35),7.);
        float lip=1.-smoothstep(.0,.095,st.y);
        float pulse=pow(.5+.5*cos(6.*st.y+time*4.),6.);
        vec3 tint=mix(vec3(1.,.24,.51),vec3(1.,.8,.33),st.y);
        gl_FragColor=vec4(tint*(.58+rim+stripes*.58+lip*1.24+pulse*.19)+vec3(.13,.25,.5)*rim,.82);
      }`,
  });
  const fronds = new T.BufferGeometry();
  const p: number[] = [],
    c: number[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i * TAU) / 32,
      r = rand() * 0.82;
    const len = 1.4 + rand() * 2.75;
    for (let j = 0; j < 42; j++) {
      for (const k of [j, j + 1]) {
        const f = k / 42;
        p.push(
          r * Math.cos(a) + 0.053 * Math.sin(43 * f + a),
          -0.12 - len * f,
          r * Math.sin(a) + 0.09 * Math.cos(a + 22 * f),
        );
        c.push(0.89 * (1 - f), (0.31 + 0.56 * rand()) * (1 - f), 0.62 * (1 - f));
      }
    }
  }
  fronds.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  fronds.setAttribute("color", new T.Float32BufferAttribute(c, 3));
  const threads = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexColors: true,
    uniforms: { time },
    vertexShader: `varying vec3 tint;uniform float time;
      void main(){vec3 pos=position;
        pos.x+=pos.y*.146*sin(pos.y*2.4+time*2.6+pos.z*5.+modelMatrix[3][0]);
        pos.z+=pos.y*.18*cos(pos.y*1.86+time*2.+pos.x*4.);
        tint=color;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
      }`,
    fragmentShader: `varying vec3 tint;void main(){gl_FragColor=vec4(tint,.84);}`,
  });
  const swarm = Array.from({ length: 38 }, (_, i) => {
    const g = group(cloud);
    const cap = mesh(g, bell, skin);
    g.add(new T.LineSegments(fronds, threads));
    glow(g, map, 0xff4881, 0, 0.12, 0, 4.8, 0.5);
    glow(g, map, 0xffbb61, 0, -0.05, 0, 1.55, 0.88);
    const hero = i < 3;
    const x = hero ? [-3.7, 1.35, 4.3][i] : rand() * 23 - 11.5;
    const z = hero ? [-7.5, -6.1, -8.8][i] : -10 - rand() * 10;
    return {
      g,
      cap,
      x,
      z,
      offset: hero ? [0.6, 2.15, 3.35][i] : rand() * 7 - 1,
      size: hero ? [0.74, 1.05, 0.6][i] : rand() * 0.62 + 0.19,
    };
  });
  return (elapsed: number) => {
    cloud.visible = elapsed >= 0 && elapsed < SHOW_SECONDS;
    if (!cloud.visible) return 0;
    time.value = elapsed;
    for (const { g, cap, x, z, offset, size } of swarm) {
      const t = elapsed - offset;
      const pulse = Math.sin(t * 4 + x);
      g.position.set(
        x + Math.sin(t * 0.8 + x) * 0.49,
        t * (1.15 + 0.14 * size) - 2.15 - 0.11 * pulse,
        z + Math.cos(t + x) * 0.52,
      );
      g.rotation.z = 0.23 * Math.sin(t * 1.1 + x);
      g.scale.copy(vec(size, size, size));
      cap.scale.set(1 + pulse * 0.09, 1 - pulse * 0.15, 1 + pulse * 0.09);
    }
    return T.MathUtils.smoothstep(elapsed, 0, 1.7) * (1 - T.MathUtils.smoothstep(elapsed, 10, SHOW_SECONDS));
  };
}
