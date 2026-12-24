import * as T from "three";
import { ball, basic, canvasMap, group, mesh, randomSequence, TAU, tube, vec } from "./forms";

// Cross sections run from the center of the disc to the two wing tips.
export function manta(scene: T.Scene) {
  const ray = group(scene);
  const rand = randomSequence(71);
  const skin = canvasMap(1024, 512, (c) => {
    c.fillStyle = "#04283c";
    c.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 1200; i++) {
      const x = rand() * 1024,
        y = rand() * 512;
      const k = Math.abs(x - 512) / 512;
      c.fillStyle = `rgba(149,244,247,${0.14 + rand() * 0.55})`;
      if (k < 0.2 && y < 100) continue;
      c.beginPath();
      c.ellipse(x, y, 0.6 + rand() * 2, 1.3 + rand() * 4, 0, 0, TAU);
      c.fill();
    }
    for (const dir of [-1, 1]) {
      c.save();
      c.translate(512, 0);
      c.scale(dir, 1);
      c.fillStyle = "#7fcdd8";
      c.beginPath();
      c.moveTo(14, 94);
      c.bezierCurveTo(90, 111, 97, 54, 148, 45);
      c.bezierCurveTo(94, 119, 118, 135, 181, 237);
      c.bezierCurveTo(116, 174, 93, 127, 14, 103);
      c.fill();
      c.restore();
    }
  });
  const clock = { value: 0 };
  const body = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { skin: { value: skin }, time: clock },
    vertexShader: `
      uniform float time;
      varying vec2 st; varying vec3 norm, pos;
      vec3 bend(vec3 p){
        float s=abs(p.z)*.25;
        p.y+=s*s*(.95*sin(time*1.05-2.35*s-.38*p.x)+.2)+.13*sin(time-2.*p.x)*s;
        return p;
      }
      void main(){
        st=uv;
        vec3 p=bend(position);
        vec3 dx=(bend(position+vec3(.01,0.,0.))-p)*100.;
        vec3 dz=(bend(position+vec3(0.,0.,.01))-p)*100.;
        vec3 n=vec3(normal.x-dx.y*normal.y,normal.y,normal.z-dz.y*normal.y);
        norm=normalize(mat3(modelMatrix)*n);
        pos=(modelMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
      }`,
    fragmentShader: `
      varying vec2 st; varying vec3 norm, pos; uniform sampler2D skin;
      void main(){
        vec3 n=normalize(norm);
        vec3 v=normalize(cameraPosition-pos);
        float edge=pow(1.-abs(dot(v,n)),3.);
        float side=abs(st.x-.5)*2.;
        vec3 color=texture2D(skin,vec2(st.x,1.-st.y)).rgb;
        color+=vec3(.015,.24,.285)*pow(max(0.,dot(n,normalize(vec3(-.37,.54,.77)))),14.);
        color*=.56+smoothstep(.1,.56,side)*.59;
        float pale=(1.-smoothstep(.54,.98,side))*(1.-smoothstep(.58,1.,st.y));
        vec3 belly=mix(vec3(.003,.03,.09),vec3(.45,.85,.9),pale);
        float gills=smoothstep(.038,.06,side)*(1.-smoothstep(.15,.19,side))*
          smoothstep(.075,.09,st.y)*(1.-smoothstep(.325,.34,st.y))*
          smoothstep(.1,.85,cos((st.y+side*.55)*109.));
        belly*=1.-gills*.67;
        color=mix(belly,color,smoothstep(-.69,-.21,n.y));
        color*=.31+.74*max(0.,dot(n,normalize(vec3(-.45,1.,.18))));
        color+=vec3(.14,.8,1.)*(.23*edge+.12*(1.-smoothstep(.0,.045,st.y)));
        color=mix(color,vec3(.002,.25,.4),smoothstep(7.,24.,distance(cameraPosition,pos))*.73);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  const xyz: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const sections = 128,
    rings = 48;
  for (let i = 0; i <= sections; i++) {
    const s = (i / sections) * 2 - 1,
      k = Math.abs(s);
    const front = -1.38 + 2.69 * Math.pow(k, 1.68) - 0.17 * Math.exp(-(((k - 0.144) / 0.065) ** 2));
    const back = 1.85 - 0.9 * Math.sin(Math.PI * k) ** 0.72 - 0.51 * k;
    for (let j = 0; j <= rings; j++) {
      const a = (TAU * j) / rings,
        u = (1 - Math.cos(a)) * 0.5;
      const h = (0.12 * (1 - k) + 0.32 * Math.exp(-((k / 0.217) ** 2))) * (1.27 - u * 0.64);
      xyz.push(
        front + (back - front) * u,
        Math.sin(a) * h + 0.15 * k + 0.14 * Math.sin(Math.PI * u) * (1 - k),
        s * 4,
      );
      uv.push(i / sections, u);
      if (i < sections && j < rings) {
        const a = i * (rings + 1) + j,
          b = a + rings + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  mesh(ray, geo, body);
  const dark = basic(0x052942),
    rim = basic(0x76c9d6),
    black = basic(0x021625);
  const dorsal = new T.Shape();
  dorsal.moveTo(0.84, 0.28);
  dorsal.bezierCurveTo(1.25, 0.38, 1.25, 0.72, 1.55, 0.78);
  dorsal.quadraticCurveTo(1.44, 0.34, 1.72, 0.1);
  dorsal.lineTo(0.84, 0.16);
  const fin = mesh(ray, new T.ShapeGeometry(dorsal), dark);
  fin.material.side = T.DoubleSide;
  const tail = [
    vec(1.2, 0.11, 0),
    vec(1.95, 0.08, 0),
    vec(3, -0.01, 0.03),
    vec(4, -0.24, 0.15),
    vec(5, -0.39, 0.25),
    vec(5.5, -0.44, 0.32),
  ];
  tube(ray, dark, tail, 0.029, false, 38);
  for (const dir of [-1, 1]) {
    const z = dir * 0.6;
    ball(ray, dark, -1.32, 0.064, z, 0.29, 0.18, 0.195);
    ball(ray, rim, -1.419, 0.07, z * 1.25, 0.076);
    ball(ray, black, -1.43, 0.07, z * 1.28, 0.064);
    ball(ray, rim, -1.456, 0.095, z * 1.36, 0.015);
    const horn = group(ray, -1.48, -0.06, z * 0.85);
    horn.rotation.y = dir * 0.09;
    horn.rotation.z = 0.25;
    const lip = ball(horn, dark, -0.199, 0, 0, 0.38, 0.099, 0.146);
    lip.rotation.x = dir * 0.5;
    tube(
      horn,
      rim,
      [
        vec(0.16, -0.1, 0),
        vec(-0.22, -0.086, -0.13 * dir),
        vec(-0.47, -0.04, -0.11 * dir),
        vec(-0.545, 0.03, 0),
      ],
      0.033,
    );
  }
  ball(ray, black, -1.37, 0, 0, 0.056, 0.102, 0.495);
  tube(ray, rim, [vec(-1.425, -0.03, -0.47), vec(-1.425, -0.11, 0), vec(-1.425, -0.03, 0.47)], 0.027);
  return (t: number) => {
    clock.value = t + 3.55;
    ray.position.set(
      -0.49 - 1.4 * Math.sin(0.146 * t),
      3.131 + 0.24 * Math.sin(t * 0.48),
      -11.26 + 0.85 * Math.cos(0.19 * t),
    );
    ray.rotation.order = "YXZ";
    ray.rotation.set(
      0.623 + 0.075 * Math.sin(0.44 * t),
      0.92 + 0.123 * Math.sin(0.24 * t),
      0.06 + 0.058 * Math.sin(0.66 * t),
    );
    ray.scale.setScalar(1.105);
  };
}
