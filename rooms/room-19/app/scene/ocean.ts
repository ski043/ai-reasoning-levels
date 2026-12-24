import * as T from "three";
import { Blocks, material, LIT, randomSource, shade, type Uniforms, type Shader } from "./blocks";

function openWater(scene: T.Scene, u: Uniforms) {
  // The water column is shaded in view directions so the light shafts continue
  // above the window as you walk up to it and look toward the surface.
  const sphere = new T.Mesh(
    new T.SphereGeometry(70, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: u,
      vertexShader: `
      varying vec3 pos;
      void main(){pos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
      fragmentShader: `
      varying vec3 pos;
      uniform float clock,party;
      float hash(float n){return fract(sin(n)*43758.5453);}
      float noise(float x){
        float i=floor(x), f=fract(x);
        return mix(hash(i),hash(i+1.),smoothstep(0.,1.,f));
      }
      void main(){
        vec3 dir = normalize(pos-cameraPosition);
        vec2 q = floor(dir.xy*550.)/550.;
        float h = smoothstep(-.31,.4,q.y);
        vec3 col = mix(vec3(.012,.055,.21),vec3(.01,.282,.635),smoothstep(-.32,.09,q.y));
        col = mix(col,vec3(.015,.764,.88),smoothstep(-.075,.32,q.y));
        float offset = q.x + .08 - q.y*.45;
        float center = 1.-smoothstep(.0,.88,abs(offset));
        col *= .68+.34*center;
        float ray = (offset/(1.25-q.y)+.05)*35.;
        float t=clock*0.12;
        float sun = noise(ray+t)*.58+noise(2.1*ray-t)*.31+noise(7.*ray+.4*t)*.11;
        float shafts = smoothstep(.37,.93,sun);
        col += vec3(.29,.45,.44)*(center*.68+.32)*(shafts+.13)*(.09+.91*h);
        col += vec3(.38,.26,.13)*pow(center,2.)*pow(h,4.);
        col += party*vec3(.32,.01,.14);
        gl_FragColor = vec4(col,1.);
      }
    `,
    }),
  );
  sphere.renderOrder = 2;
  scene.add(sphere);
}

function bubbles(scene: T.Scene, u: Uniforms) {
  const r = randomSource(431);
  const origins: number[] = [];
  for (const [x, z] of [
    [-2.66, -4.21],
    [2.39, -4.63],
    [0.31, -8.74],
    [-1.31, -6.94],
  ]) {
    for (let j = 0; j < 10; j++) origins.push(x + r() * 0.41 - 0.2, r() * 6, z + r() * 0.18);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(origins, 3));
  const bubbleMaterial = new T.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float clock;
      varying float alpha;
      void main(){
        float k=fract(13.07*position.y);
        float s=mod(position.y+clock*(.21+.22*k),5.8);
        vec3 p=position;
        p.y=s-.53;
        p.x+=.084*sin(2.5*s+4.*k);
        alpha=.47*smoothstep(.33,1.17,s)*(1.-smoothstep(3.7,5.8,s));
        vec4 v=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp((22.+72.*k)/(-v.z),3.,36.);
      }`,
    fragmentShader: `
      varying float alpha;
      void main(){
        vec2 q=(floor(gl_PointCoord*10.)+.5)*.1-.5;
        float r=length(q);
        float edge=step(.352,r)*(1.-step(.504,r));
        float glint=1.-step(.114,length(q+vec2(.195,.24)));
        gl_FragColor=vec4(.56,.965,1.,alpha*max(edge*.82,glint*2.));
      }`,
  });
  const cloud = new T.Points(geo, bubbleMaterial);
  cloud.frustumCulled = false;
  scene.add(cloud);
}

// Cross sections along the shark's spine. Head, back, caudal keel and flukes
// share a moving coordinate system so spots and fins follow the same stroke.
function whaleShark(scene: T.Scene, shader: Shader) {
  const b = new Blocks(),
    r = randomSource(951);
  const s = 0.119;
  const profile = [
    [-34, 1, 4, -1],
    [-33, 3, 7, 0],
    [-31, 5, 9, 0],
    [-27, 7, 10, 1],
    [-20, 8.2, 10.5, 1.45],
    [-13, 9.1, 10, 1.5],
    [-4, 8.8, 9.1, 1.6],
    [6, 7.3, 7.2, 1.55],
    [13, 5.5, 5.3, 1.4],
    [20, 3.7, 3.2, 1.25],
    [27, 2.35, 1.8, 1.6],
    [31, 2.3, 1.5, 1.65],
  ];
  for (let i = -34; i <= 31; i++) {
    const k = profile.findIndex((row) => row[0] >= i);
    const a = profile[Math.max(0, k - 1)],
      d = profile[k];
    const lerp = (j: number) => T.MathUtils.lerp(a[j], d[j], (i - a[0]) / Math.max(1, d[0] - a[0]));
    const h = lerp(1),
      w = lerp(2),
      y = lerp(3);
    for (let j = Math.ceil(y - h); j <= Math.floor(y + h); j++) {
      const f = (j - y) / h;
      const wide = Math.max(1, Math.round(w * Math.pow(Math.max(0, 1 - f * f), 0.43)));
      const belly = f < -0.37 - 0.07 * Math.cos(i * 0.62) || (i < -31 && j < 0);
      const spot = (i + 36) % 4 === (((Math.floor(j / 3) % 2) + 2) % 2) * 2 && (j + 12) % 3 === 0;
      const stripe = ((i + 36) % 9 === 0 || j === 2) && i > -28;
      let c = belly
        ? f < -0.78
          ? 0x76c5d0
          : 0xc6f3e7
        : spot || (r() < 0.065 && f > -0.22)
          ? 0xb7ffff
          : stripe
            ? 0x4085a5
            : f > 0.72
              ? 0x358fae
              : f > 0.26
                ? 0x235888
                : 0x183863;
      if (i < -27 && j === Math.floor(-1.15 + (i + 34) * 0.33)) c = 0x071a3a;
      if (i >= -19 && i <= -11 && i % 2 && f > -0.4 && f < 0.27) c = 0x0b2548;
      b.add(s * i, s * j, 0, s * 1.003, s * 1.003, wide * 2 * s, shade(c, 0.94 + r() * 0.12));
    }
  }
  for (const side of [-1, 1]) {
    b.add(-29 * s, 1.4 * s, side * 9.5 * s, 3.7 * s, 3.5 * s, 1.7 * s, 0x123154);
    b.add(-29 * s, 1.4 * s, side * 10.25 * s, 2.7 * s, 2.6 * s, s, 0x03152e);
    b.add(-29.5 * s, 2 * s, side * 10.8 * s, s, s, s * 0.18, 0xcaffff, LIT);
    for (let j = 0; j < 15; j++) {
      b.add(
        (-10 + j * 0.94) * s,
        (-1 - j * 0.53) * s,
        (8 + j) * side * s,
        (14 - j * 0.83) * s,
        (3.4 - j * 0.15) * s,
        s * 1.1,
        j < 10 ? 0x164577 : 0x15375f,
      );
      if (j % 3 === 0 && j < 12)
        b.add((-13 + j * 1.1) * s, (-1.55 - j * 0.54) * s, (8.58 + j) * side * s, 1.1 * s, s, s * 0.3, 0x72ccda);
    }
    for (let j = 0; j < 6; j++)
      b.add((15 + j) * s, (-1 - j * 0.67) * s, (4 + j * 0.9) * side * s, (7 - j) * s, 1.2 * s, 1.1 * s, 0x235283);
  }
  for (let j = 0; j < 10; j++)
    b.add(
      (-0.5 + j * 0.48) * s,
      (9 + j) * s,
      0,
      (14 - j * 1.25) * s,
      1.05 * s,
      (4 - j * 0.3) * s,
      j % 3 === 0 ? 0x306997 : 0x205883,
    );
  for (let j = 0; j < 4; j++)
    b.add((20 + j * 0.57) * s, (4 + j) * s, 0, (6 - j * 1.3) * s, 1.05 * s, 1.6 * s, 0x26577e);
  for (let j = -11; j <= 16; j++) {
    const f = Math.abs(j) / (j < 0 ? 11 : 16);
    const x = 30 + (j < 0 ? 7 : 9) * f ** 1.45;
    const w = (1 - f) * 7 + 1;
    b.add(x * s, (1.46 + j) * s, 0, w * s, 1.04 * s, (3 - f * 1.75) * s, j < 0 ? 0x154276 : 0x27608f);
    if (j % 3 === 0 && f < 0.9)
      b.add((x - 0.5) * s, (1.46 + j) * s, (1.55 - f * 0.87) * s, 0.87 * s, s, s * 0.21, 0x9cdeed);
  }
  const shark = b.build(scene, shader, 0, 2.92, -10.4, 0.24);
  return (t: number) => {
    shark.position.x = -0.13 - Math.sin(0.12 * t) * 1.29;
    shark.position.y = 2.86 + Math.sin(0.64 * t) * 0.16;
    shark.position.z = -10.5 + Math.sin(t * 0.21) * 0.74;
    shark.rotation.y = 0.24 + Math.sin(0.35 * t) * 0.085;
    shark.rotation.z = -0.025 + Math.sin(0.65 * t) * 0.032;
    shark.rotation.x = Math.sin(0.8 * t) * 0.042;
  };
}

function reef(scene: T.Scene, ocean: Shader, kelp: Shader) {
  const b = new Blocks(),
    weeds = new Blocks(),
    r = randomSource(336);
  const pick = (colors: number[]) => colors[Math.floor(r() * colors.length)];
  const corals = [0xe9526d, 0xff895a, 0xfa527f, 0x9c5ac5, 0xffbf57];
  function antlers(x: number, y: number, z: number, size: number, color: number) {
    const unit = size / 13;
    function stem(px: number, py: number, pz: number, dx: number, length: number, level: number) {
      for (let j = 0; j < length; j++) {
        const w = level === 2 ? 1 : level === 1 ? 1.45 : 2;
        b.add(
          px,
          py,
          pz,
          unit * w,
          unit * 1.4,
          unit * w,
          j >= length - 1 ? shade(color, 1.42) : shade(color, 0.79 + j * 0.04),
        );
        if (level < 2 && (j === 2 || j === 5 || j === 8)) {
          stem(px, py, pz, j === 5 ? -1 : 1, Math.ceil(length * 0.62), level + 1);
        }
        if (j < length * 0.6 || r() > 0.72) px += (dx + (r() - 0.5) * 0.7) * unit;
        py += unit;
        pz += unit * (r() - 0.5);
      }
    }
    stem(x, y, z, 0, 10, 0);
  }
  function weed(x: number, y: number, z: number, h: number) {
    h = Math.min(h, Math.max(0.45, Math.abs(x) * 0.72 - y - 0.38));
    const c = pick([0x118175, 0x109987, 0x13708b, 0x10b095, 0x1fbca1]);
    for (let j = 0; j < 15; j++) {
      const w = 0.15 * (1 - j / 18);
      const xx = x + Math.sin(j * 0.38 + x) * 0.17;
      weeds.add(xx, y + (j * h) / 15, z, w, h * 0.074, w, c);
      if (j % 2 === 0) {
        const side = j % 4 === 0 ? 1 : -1;
        weeds.add(xx + w * side, y + ((j + 0.23) * h) / 15, z, w * 2.32, h * 0.05, w * 0.77, shade(c, 1.18));
        weeds.add(xx + w * 2 * side, y + ((j + 0.65) * h) / 15, z, w, h * 0.063, w * 0.77, shade(c, 1.3));
      }
    }
  }
  b.add(0, -4.5, -14, 55, 2, 30, 0x16507d);
  for (let i = 0; i < 90; i++) {
    const x = r() * 60 - 30,
      z = -16 - r() * 17,
      h = Math.pow(r(), 3) * 6 + 1 + Math.abs(x) * 0.21;
    b.add(x, -4 + h / 2, z, 2 + r() * 3, h, 1.5 + r() * 4, 0x05365e);
    for (let j = -2; j <= 2; j++)
      b.add(x + 0.54 * j, -4 + h * 0.54, z + 1, 0.73, h * (0.85 + r() * 0.28), 1.1, 0x07365c);
  }
  for (let i = 0; i < 78; i++) {
    const x = r() * 25 - 12.5,
      z = -6.8 - r() * 8;
    const y = -3 + r() * 1.7 + Math.min(2, Math.abs(x * 0.29));
    b.add(x, (y - 5) / 2, z, 1.5 + r() * 1.6, y + 5, 2.3, shade(0x073258, 0.62 + r() * 0.6));
    if (i % 2) weed(x, y, z, 0.5 + r() * 3.7);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 27; i++) {
      const x = side * (2.35 + r() * 5.4);
      const z = -4.25 - r() * 3.6;
      const y = -1.6 + 0.35 * Math.abs(x) + r() * 0.68 + (z + 4) * 0.23;
      b.add(x, (y - 4) / 2, z, 0.8 + r() * 0.9, y + 4, 1.4, shade(0x0d335e, 0.6 + r() * 0.68));
      for (let j = 0; j < 4; j++) {
        b.add(
          x + r() - 0.5,
          y + 0.03,
          z + r() - 0.5,
          0.28 + r() * 0.5,
          0.15 + r() * 0.27,
          0.4 + r() * 0.4,
          pick([0x18587b, 0x20657d, 0x1b6979, 0x2c487e]),
        );
      }
      if (i % 2 === 0) antlers(x, y + 0.12, z, 0.55 + r() * 0.95, pick(corals));
      else weed(x, y, z, 0.8 + r() * 2.6);
    }
    for (let i = 0; i < 11; i++) weed(side * (4.4 + r() * 2.5), 0.5, -4.5 - r() * 3, 2 + r() * 5);
    antlers(side * 3.5, 0.44, -4.15, 1.05, side === 1 ? 0xff8760 : 0xff4b70);
    antlers(side * 2.77, 0.27, -4.14, 0.68, side === 1 ? 0xff5188 : 0xff9942);
  }
  for (let i = 0; i < 42; i++) {
    const x = r() * 7.5 - 3.75,
      z = -4 - r() * 0.87,
      y = -0.44 + 0.18 * Math.abs(x) + r() * 0.42;
    b.add(x, y - 0.9, z, 0.4 + r() * 0.7, 1.8, 0.42 + r() * 0.52, shade(0x143862, 0.63 + r() * 0.72));
    b.add(x, y, z, 0.35 + r() * 0.56, 0.2, 0.53, shade(0x198885, 0.64 + r() * 0.64));
    if (i % 4 === 0) antlers(x, y + 0.05, z, 0.32 + r() * 0.45, pick(corals));
    if (i % 6 === 1) weed(x, y, z, 0.7 + r() * 0.42);
  }
  b.build(scene, ocean);
  weeds.build(scene, kelp);
}

function sealife(scene: T.Scene, u: Uniforms, shader: Shader) {
  const r = randomSource(295);
  const school = new T.Group();
  scene.add(school);
  const fish: T.Mesh[] = [];
  for (const color of [0xff9841, 0xffdd51, 0x56fafa, 0xff6078, 0x06305e]) {
    const b = new Blocks();
    b.add(0, 0, 0, 0.7, 0.39, 0.21, color);
    b.add(0.02, 0, 0, 0.48, 0.56, 0.175, shade(color, 1.03));
    b.add(-0.38, 0, 0, 0.16, 0.21, 0.16, color);
    b.add(0.37, 0, 0, 0.24, 0.18, 0.13, color);
    b.add(0.51, 0, 0, 0.13, 0.36, 0.09, color);
    b.add(0.61, 0, 0, 0.09, 0.51, 0.057, color);
    if (color !== 0x06305e) {
      b.add(-0.1, 0, 0, 0.105, 0.49, 0.24, 0xffefc8);
      b.add(0.23, 0, 0, 0.093, 0.39, 0.23, 0xffefc8);
      b.add(-0.285, 0.063, 0, 0.085, 0.094, 0.235, 0x0a2344);
    }
    fish.push(b.build(school, shader));
  }
  const swimmers: T.Object3D[] = [];
  for (let i = 0; i < 95; i++) {
    const small = i >= 17;
    const obj = fish[small ? 4 : i % 4].clone();
    const dir = Math.floor(i / 8) % 2 ? 1 : -1;
    obj.scale.setScalar(small ? 0.14 + r() * 0.32 : 0.21 + r() * 0.36);
    obj.rotation.y = dir === 1 ? Math.PI - 0.31 : 0.19;
    const x = small ? r() * 36 - 18 : (i < 8 ? -1 : 1) * (0.61 + (i % 8) * 0.71 + r() * 0.21);
    const y = small ? 0.55 + r() * 6 : (i < 8 ? 0.79 : 1.38) + r() * 0.76;
    const z = small ? -13 - r() * 8 : -5 - r() * 3;
    obj.userData = { x, y, z, dir, speed: small ? 0.35 + r() * 0.32 : 0.26 + r() * 0.22 };
    school.add(obj);
    swimmers.push(obj);
  }
  fish.forEach((obj) => obj.removeFromParent());
  const motes = new T.BufferGeometry();
  const pos = Array.from({ length: 1450 }, () => [r() * 24 - 12, r() * 10 - 3, -3.5 - r() * 16]).flat();
  motes.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  const dust = new T.Points(
    motes,
    new T.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
      uniform float clock;
      varying float strength;
      void main() {
        vec3 p = position;
        p.y=mod(p.y+clock*(.048+fract(p.x)*.2),10.)-2.;
        p.x+=.14*sin(clock*1.1+p.z);
        vec4 v=modelViewMatrix*vec4(p,1.);
        strength = .48+.38*sin(clock*1.4+position.y*17.);
        gl_PointSize=clamp(30.*fract(position.z)/(-v.z),1.,4.);
        gl_Position=projectionMatrix*v;
      }`,
      fragmentShader: `
      varying float strength;
      void main(){gl_FragColor=vec4(.46,.94,1.,strength);}`,
    }),
  );
  scene.add(dust);
  return (t: number) => {
    swimmers.forEach((obj, i) => {
      const { x, y, z, dir, speed } = obj.userData;
      const half = i >= 17 ? 18 : 9;
      obj.position.set(
        ((x + half * 2001 + t * dir * speed) % (2 * half)) - half,
        y + Math.sin(t * 1.6 + i * 9) * 0.12,
        z + 0.18 * Math.sin(t * 0.55 + i * 82),
      );
      obj.rotation.z = 0.12 * Math.sin(t * 1.6 + i * 9);
    });
  };
}

// The royal visitor lives below the observation deck between calls.
function visitor(scene: T.Scene, shader: Shader) {
  const octopus = new T.Group();
  scene.add(octopus);
  const b = new Blocks(),
    eyes = new Blocks();
  const hot = 0xfe4688,
    pink = 0xff83b6,
    dark = 0x571651,
    gold = 0xffc13f;
  for (let j = 0; j < 22; j++) {
    const width = [7, 9, 11, 12, 13, 13, 13, 13, 13, 13, 13, 13, 13, 12, 12, 11, 11, 10, 9, 8, 6, 4][j];
    b.add(0, j * 0.103, 0, width * 0.206, 0.105, 1.03, j < 2 ? 0xd72d70 : j < 17 ? hot : pink);
    b.add(0, j * 0.103, 0.55, (width - 2) * 0.206, 0.105, 0.3, j < 2 ? hot : j > 14 ? pink : 0xfe5b95);
  }
  for (const s of [-1, 1]) {
    eyes.add(0.56 * s, 0.89, 0.74, 0.41, 0.58, 0.08, dark);
    eyes.add(0.56 * s, 0.89, 0.74, 0.52, 0.37, 0.08, dark);
    eyes.add(0.56 * s - 0.068, 1.01, 0.8, 0.15, 0.16, 0.084, 0xffffff, LIT);
    eyes.add(0.56 * s + 0.078, 0.79, 0.8, 0.072, 0.071, 0.082, 0xf373bd, LIT);
    b.add(0.86 * s, 0.57, 0.73, 0.32, 0.12, 0.08, 0xffb596);
    b.add(0.145 * s, 0.56, 0.74, 0.086, 0.13, 0.08, dark);
  }
  b.add(0, 0.478, 0.74, 0.235, 0.092, 0.1, dark);
  for (let i = -4; i <= 4; i++) {
    const h = i % 4 === 0 ? 0.56 : Math.abs(i) % 2 ? 0.4 : 0.24;
    b.add(i * 0.115, 2.015 + h / 2, 0.71, 0.117, h, 0.26, gold, LIT);
  }
  b.add(0, 2.273, 0.878, 0.15, 0.18, 0.09, 0x6effff, LIT);
  b.add(0, 2.08, 0.753, 1.13, 0.12, 0.32, 0xffe96c, LIT);
  for (let i = 0; i < 3; i++) b.add(-0.66 + i * 0.12, 1.54 + i * 0.095, 0.72, 0.17, 0.15, 0.08, 0xffb6ce, LIT);
  b.build(octopus, shader);
  const blink = eyes.build(octopus, shader);
  const arms: T.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const tentacle = new Blocks();
    for (let j = 0; j < 15; j++) {
      const d = 0.376 - j * 0.012;
      tentacle.add(0.145 * j, -0.42 * Math.sin(j * 0.27), 0, d, d, d, j < 8 ? hot : pink);
      if (j % 2 === 1)
        tentacle.add(
          0.145 * j,
          -0.42 * Math.sin(j * 0.27) - d * 0.32,
          d * 0.43,
          d * 0.54,
          d * 0.46,
          d * 0.28,
          0xffd3ae,
        );
    }
    const arm = tentacle.build(octopus, shader, Math.sign(i - 3.5) * 0.52, 0.1, -0.3 + (i % 4) * 0.2);
    if (i < 4) arm.scale.x = -1;
    arms.push(arm);
  }
  octopus.scale.setScalar(0.93);
  octopus.visible = false;
  return (t: number) => {
    octopus.visible = t >= 0 && t < 10;
    if (!octopus.visible) return;
    const rise = T.MathUtils.smoothstep(t, 0, 1.65) - T.MathUtils.smoothstep(t, 8, 10);
    octopus.position.set(0.55 * Math.sin(t * 1.85), -3.4 + 4.89 * rise + 0.13 * Math.sin(t * 3.7), -5.5);
    octopus.rotation.z = Math.sin(3 * t) * 0.105;
    blink.scale.y = Math.sin(t * 3.3) > 0.96 ? 0.15 : 1;
    blink.position.y = 0.89 * (1 - blink.scale.y);
    arms.forEach((arm, i) => {
      const sign = i < 4 ? -1 : 1;
      arm.rotation.z = sign * (((i % 4) - 2) * 0.68 + 0.36 * Math.sin(t * 5.3 + i * 1.8));
      arm.rotation.y = sign * Math.cos(t * 3 + i) * 0.22;
    });
  };
}

export function ocean(scene: T.Scene, u: Uniforms) {
  const water = material(u, "OCEAN");
  openWater(scene, u);
  reef(scene, water, material(u, "KELP"));
  bubbles(scene, u);
  const animateShark = whaleShark(scene, material(u, "WHALE"));
  const animateFish = sealife(scene, u, material(u, "FISH"));
  const animateVisitor = visitor(scene, water);
  return (t: number, surprise: number) => {
    animateShark(t);
    animateFish(t);
    animateVisitor(surprise);
  };
}
