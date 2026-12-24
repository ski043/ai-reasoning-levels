import * as T from "three";
import { V, mesh, seed, pi, tau, paint, group, surface, batch } from "./craft";

const waterShader = `
  varying vec3 direction;
  uniform float time, bloom;
  uniform sampler2D grain;
  float n(vec2 p){return texture2D(grain,p).r;}
  void main(){
    vec3 d=normalize(direction);
    float t=time*.017, h=d.y;
    vec3 light=normalize(vec3(-.36,.64,-1.));
    float facing=max(0., dot(d,light));
    
    vec3 col=mix(vec3(.01,.088,.16),vec3(.004,.285,.49),smoothstep(-.4,.075,h));
    col=mix(col,vec3(.045,.68,.79),smoothstep(-.14,.61,h));
    col+=vec3(.05,.24,.23)*pow(facing,6.);
    // Successive strata of suspended silt catch the shafts of sunlight.
    vec2 uv=d.xz/(d.y+1.23);
    uv.x+=uv.y*.27;
    uv.x=uv.x*.78;
    float rays=n(vec2(uv.x*.49+t*.13,uv.y*.17-t*.41));
    rays+=.64*n(vec2(uv.x*1.65-t*.32,uv.y*.48+t*.3));
    rays+=.16*n(vec2(uv.x*7.+t*.15,uv.y*2.-t*.51));
    float streak=pow(max(0.,rays-.31),2.3);
    float wav=.5+.5*sin(uv.x*41.+t*3.+uv.y*13.);
    float shafts=(.039+.31*pow(facing,5.)) * smoothstep(-.46,.51,h);
    col+=vec3(.76,1.,.93)*shafts*(streak+wav*.59);
    col+=vec3(.5,.59,.47)*pow(facing,23.);
    float mottling=n(uv*.65+t*.15)-.5;
    col+=vec3(.025,.055,.07)*mottling;
    vec2 p=d.xz/max(.01,h);
    float ripples=n(p*.42+vec2(t,-t*.55)+.016*n(p+t*.4));
    float s=n(p*.39-vec2(t*.7,t*.33)+ripples*.04);
    col+=smoothstep(.16,.65,h)*((ripples+s)*.44-.39)*vec3(.7,1.,1.);
    col=mix(col,col*vec3(.32,.21,.55)+vec3(.055,.005,.125),bloom*.95);
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(col,0.,1.),1.));
  }
`;

function water(scene: T.Scene) {
  const rng = seed(312);
  const grain = paint(
    128,
    (c, n) => {
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          c.fillStyle = "hsl(0,0%," + rng() * 100 + "%)";
          c.fillRect(i, j, 1, 1);
        }
    },
    128,
    false,
  );
  grain.magFilter = T.LinearFilter;
  const m = new T.ShaderMaterial({
    vertexShader: `varying vec3 direction;
    void main(){ direction = position;gl_Position=projectionMatrix * viewMatrix * vec4(cameraPosition+position,1.);}`,
    fragmentShader: waterShader,
    uniforms: { grain: { value: grain }, time: { value: 0 }, bloom: { value: 0 } },
    side: T.BackSide,
    depthWrite: false,
  });
  const sky = mesh(scene, new T.SphereGeometry(80, 32, 16), m);
  sky.renderOrder = 5;
  return m.uniforms;
}

// Sunlight fades from turquoise to deep indigo with depth. Evaluated on the
// reef vertices to keep the fine coral branches inexpensive to render.
function reef(scene: T.Scene) {
  const root = group(scene);
  const rng = seed(706);
  const m = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms: {
      time: { value: 0 },
      bloom: { value: 0 },
      noiseMap: {
        value: paint(
          128,
          (c, n) => {
            const random = seed(4);
            for (let i = 0; i < n * n; i++) {
              c.fillStyle = "hsl(0,0%," + random() * 100 + "%)";
              c.fillRect(i % 128, i >> 7, 1, 1);
            }
          },
          128,
          false,
        ),
      },
    },
    vertexShader: `
      varying vec3 tint;
      varying vec3 crags;
      uniform float time,bloom;
      void main(){
        vec3 pos=(modelMatrix*vec4(position,1.)).xyz;
        vec3 N=normalize(mat3(modelMatrix)*normal);
        vec2 p=pos.xz+.36*pos.y;
        float t=time*.6;
        float ray=sin(p.x*4.+t+sin(2.3*p.y+t))+sin(5.2*p.y+sin(3.5*p.x-t));
        float lit=.34+.76*max(0.,dot(N,vec3(-.33,.87,-.36)))+.23*N.y;
        lit+=.5*pow(max(1.-abs(ray)*.8,0.),4.)*max(N.y,.1);
        float f=clamp((pos.y+3.)/5.,.28,1.);
        vec3 c=color*lit*vec3(.72,1.15,1.27)*f;
        c+=vec3(.002,.025,.046)*f;
        float dist=length(cameraPosition-pos);
        float fog=1.-exp(-.00335*max(0.,dist-6.)*max(0.,dist-6.));
        crags=vec3(pos.xz+pos.y*vec2(.56,-.87),(1.-fog)*smoothstep(-.04,.23,.24-color.r));
        c*=vec3(1.14,.89,.98);
        vec3 sea=mix(vec3(.001,.015,.049),vec3(.001,.192,.361),smoothstep(-3.,6.,pos.y));
        tint=mix(c,sea,fog);
        tint=mix(tint,tint*vec3(.68,.27,.81)+vec3(.012,.001,.045),bloom);
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
      }`,
    fragmentShader: `
      varying vec3 tint;
      varying vec3 crags;
      uniform sampler2D noiseMap;
      uniform float time,bloom;
      float n(vec2 uv){return texture2D(noiseMap,uv).r;}
      void main(){
        vec2 p=crags.xy;
        float q=n(.082*p)*.5+n(.269*p)*.33+n(.926*p)*.17;
        float m=n(.023*p+.004*time);
        float edge=1.-abs(sin(7.*p.x+2.*m+sin(3.*p.y+time*.53))+sin(5.7*p.y-1.2*m+sin(5.*p.x-time*.37)));
        float caustic=pow(max(0.,edge),8.)*(.16+.4*m);
        vec3 col=tint*(1.+crags.z*(q*1.2-.62+caustic));
        col+=vec3(.005,.038,.036)*max(0.,q-.44)*crags.z*(1.-.8*bloom);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
  function add(g: T.BufferGeometry, color: T.Color, bright = 0) {
    const a = g.getAttribute("position"),
      cols = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      const f = 0.91 + 0.16 * rng() + bright * a.getY(i);
      color.toArray(cols, i * 3);
      cols[i * 3] *= f;
      cols[i * 3 + 1] *= f;
      cols[i * 3 + 2] *= f;
    }
    g.setAttribute("color", new T.BufferAttribute(cols, 3));
    return mesh(root, g, m);
  }
  function rock(x: number, y: number, z: number, r: number, h: number, detail = 2) {
    const g = new T.IcosahedronGeometry(1, detail),
      a = g.getAttribute("position");
    const f = rng() * 30;
    for (let i = 0; i < a.count; i++) {
      const u = a.getX(i),
        v = a.getY(i),
        w = a.getZ(i);
      const n =
        1 +
        0.128 * Math.sin(u * 7 + f) * Math.cos(6 * v + f) * Math.sin(8 * w + f) +
        0.054 * Math.sin(u * 16 + v * 15 + w * 21);
      a.setXYZ(i, u * n, v * n, w * n);
    }
    const old = g.getAttribute("normal").clone();
    g.computeVertexNormals();
    const normals = g.getAttribute("normal");
    for (let i = 0; i < a.count; i++) {
      const normal = V()
        .fromBufferAttribute(normals, i)
        .lerp(V().fromBufferAttribute(old, i), 0.69)
        .normalize();
      normals.setXYZ(i, normal.x, normal.y, normal.z);
    }
    const b = add(
      g,
      new T.Color().setHSL(0.48 + rng() * 0.11, 0.46 + rng() * 0.38, 0.058 + 0.128 * rng()),
      0.25,
    );
    b.position.set(x, y, z);
    b.scale.set(r, h, 0.84 * r);
  }
  // Joined, tapering coral limbs in one dynamic-size buffer.
  const tips: number[] = [],
    shades: number[] = [];
  const verts: number[] = [],
    cols: number[] = [],
    normals: number[] = [];
  function fan(x: number, y: number, z: number, height: number, hue: number) {
    const spin = (rng() - 0.5) * 1.8;
    const color = new T.Color().setHSL(hue, 0.84, 0.57);
    function limb(start: T.Vector3, angle: number, len: number, width: number, n: number) {
      const dir = V(
        Math.cos(spin) * Math.sin(angle),
        Math.cos(angle),
        Math.sin(spin) * Math.sin(angle) + (rng() - 0.5) * 0.37,
      ).normalize();
      const end = start.clone().addScaledVector(dir, len);
      const a = V(0, 0, 1).cross(dir).normalize(),
        b = dir.clone().cross(a);
      const light = 1.94 - 0.33 * n;
      function vertex(i: number, top: boolean) {
        const q = (tau * i) / 5,
          u = Math.cos(q),
          v = Math.sin(q);
        const nx = a.x * u + b.x * v,
          ny = a.y * u + b.y * v,
          nz = a.z * u + b.z * v;
        const p = top ? end : start,
          r = (top ? 0.83 : 1) * width;
        verts.push(p.x + r * nx, p.y + r * ny, p.z + r * nz);
        cols.push(color.r * light, color.g * light, color.b * light);
        normals.push(nx, ny, nz);
      }
      for (let j = 0; j < 5; j++) {
        vertex(j, false);
        vertex(j, true);
        vertex(j + 1, false);
        vertex(j + 1, false);
        vertex(j, true);
        vertex(j + 1, true);
      }
      if (n === 0) {
        tips.push(end.x, end.y, end.z);
        shades.push(color.r + 0.42, color.g + 0.19, color.b + 0.11);
      }
      if (n > 0) {
        limb(end, angle * 0.83 + 0.14 + rng() * 0.59, len * (0.57 + 0.28 * rng()), width * 0.73, n - 1);
        limb(end, angle * 0.83 - 0.14 - rng() * 0.59, len * (0.56 + 0.31 * rng()), width * 0.73, n - 1);
      }
    }
    for (let j = -1; j < 2; j++) limb(V(x, y, z), j * 0.8, height * 0.337, height * 0.052, height > 1 ? 4 : 3);
  }
  function plate(x: number, y: number, z: number, r: number, hue: number) {
    const f = rng() * tau;
    for (let i = 0; i < 4; i++) {
      const g = surface(24, 3, (u, v) => {
        const a = -tau * u,
          rad = v * (0.8 + 0.23 * Math.sin(3 * a + f + i) + 0.125 * Math.sin(7 * a - f)) * r * (1 - i * 0.15);
        return V(rad * Math.cos(a), rad * (0.24 + 0.15 * Math.cos(5 * a + f)), rad * Math.sin(a));
      });
      const o = add(g, new T.Color().setHSL(hue, 0.87, 0.34 + 0.083 * i), 1.9);
      o.position.set(x, y + 0.2 * r * i, z);
    }
  }
  function outcrop(x: number, y: number, z: number, r: number) {
    rock(x, y - r * 0.86, z, r, r, 4);
    for (let j = 0; j < 12; j++) {
      const a = (j * tau) / 12,
        d = 0.72 * r * rng(),
        s = 0.18 + rng() * 0.45;
      const u = x + Math.sin(a) * d,
        v = y - ((d * d) / r) * 0.6 + rng() * 0.16,
        w = z + Math.cos(a) * d;
      rock(u, v - 0.15, w, s, s * 0.69);
      if (j % 3 === 0)
        fan(u, v, w, 0.49 + rng() ** 2 * 1.16, [0.01, 0.05, 0.955, 0.79, 0.91][Math.floor(rng() * 5)]);
      else if (j % 3 === 1) plate(u, v, w, s * 1.32, [0.96, 0.067, 0.113, 0.474][Math.floor(rng() * 4)]);
      else {
        for (let k = 0; k < 7; k++) {
          const col = new T.Color().setHSL(0.43 + rng() * 0.13, 0.76, 0.18 + rng() * 0.32);
          const g = surface(2, 7, (q, t) => {
            const a = k * 0.95,
              L = 0.24 + 0.36 * Math.sin(a) * Math.sin(a);
            const w = (q - 0.5) * 0.18 * Math.pow(Math.sin(pi * t), 0.6);
            return V(
              w * Math.cos(t * 3) + Math.sin(a) * L * t * t + 0.06 * Math.sin(6 * t + a),
              t * L * 1.34,
              w * Math.sin(t * 3) + Math.cos(a) * L * t * t,
            );
          });
          add(g, col, 0.8).position.set(u, v, w);
        }
      }
    }
  }
  for (let i = 0; i < 95; i++) {
    const a = rng() * tau,
      r = 22 + rng() * 18;
    rock(Math.sin(a) * r, -8, Math.cos(a) * r, 2 + rng() * 6, 4 + rng() ** 2 * 7, 4);
  }
  for (let i = 0; i < 30; i++) {
    const x = rng() * 36 - 18,
      z = -10 - rng() * 12;
    rock(x, -4.8, z, 1 + rng() * 3, 2 + rng() ** 2 * 3, 6);
  }
  for (const sign of [-1, 1]) {
    for (let j = 0; j < 5; j++) {
      const dx = (5.65 + j * 1.6) * sign;
      rock(dx, -2, -10 - j * 1.45, 2.3, 3 + j * 0.79);
      outcrop(dx, 0.24 + 0.51 * j, -9 - j * 1.42, 1.8);
    }
    outcrop(sign * 5.6, 1.28, -5.99, 1.36);
    outcrop(sign * 4, 0.08, -5.96, 1.29);
    outcrop(sign * 2.75, -0.63, -6.3, 1.14);
    for (let j = 0; j < 5; j++) outcrop(sign * (8.8 + rng()), rng() * 0.9, -4 + j * 2.3, 1.56);
  }
  for (let i = 0; i < 6; i++) outcrop(-4.8 + i * 1.88, -0.89 + rng() * 0.47, -10 - rng() * 3, 1.49);
  for (let i = 0; i < 6; i++) outcrop(-3.14 + i * 1.23, -1.38 + rng() * 0.44, -5.89 - rng() * 0.66, 1.14);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) outcrop(s * (5.25 + rng() * 1.28), 0.3 + rng() * 1.03, -6 - rng() * 2, 1.21);
  }
  batch(root);
  const polyps = new T.BufferGeometry();
  polyps.setAttribute("position", new T.Float32BufferAttribute(tips, 3));
  polyps.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  scene.add(
    new T.Points(
      polyps,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexColors: true,
        uniforms: m.uniforms,
        vertexShader: `
      varying vec3 c;
      varying float light;
      uniform float time,bloom;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        c=color;
        light=(.44+.25*cos(position.x*45.+time)+bloom*.25)*smoothstep(-21.,-4.,p.z);
        gl_PointSize=clamp(47./-p.z,1.,14.);
      }`,
        fragmentShader: `
      varying vec3 c;
      varying float light;
      void main(){
        float a=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(c,light*(1.-smoothstep(.23,1.,a)));
      }`,
      }),
    ),
  );
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
  mesh(root, g, m);
  return m.uniforms;
}

function motes(scene: T.Scene) {
  const rng = seed(90),
    count = 2300,
    v = [],
    size = [];
  for (let i = 0; i < count; i++) {
    v.push(rng() * 34 - 17, rng() * 13 - 3, -4.3 - rng() * 18);
    size.push(0.35 + 1.9 * rng() ** 4);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(v, 3));
  g.setAttribute("radius", new T.Float32BufferAttribute(size, 1));
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { time: { value: 0 } },
    vertexShader: `uniform float time;
      attribute float radius;
      varying float alpha;
      void main(){
        vec3 p=position;
        p.y=mod(p.y+3.+time*(radius*.026+.033),13.)-3.;
        p.x+=sin(p.y+time*.25+p.z)*.37;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(23.*radius/-mv.z,1.,8.);
        alpha=.22+.22*sin(time*1.21+p.x*22.)+.17*radius;
      }`,
    fragmentShader: `varying float alpha;
      void main(){
        float a=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(.63,.94,1.,alpha*.68*max(0.,1.-a*a));
      }`,
  });
  scene.add(new T.Points(g, m));
  return m.uniforms;
}

export function ocean(scene: T.Scene) {
  const sea = water(scene),
    rocks = reef(scene),
    dust = motes(scene);
  scene.fog = new T.FogExp2(0x03769a, 0.033);
  return (t: number, bloom: number) => {
    sea.time.value = rocks.time.value = dust.time.value = t;
    sea.bloom.value = rocks.bloom.value = bloom;
  };
}
