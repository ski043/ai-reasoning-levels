import * as T from "three";
import { Craft, PI, box, canvas, cyl, grain, group, light, mesh, orb, plane, random, ring, rod } from "./craft";

function dial() {
  return canvas(768, 768, (c) => {
    c.translate(384, 384);
    c.fillStyle = "#fbe1ae";
    c.fillRect(-384, -384, 768, 768);
    c.fillStyle = "#211a15";
    c.textAlign = "center";
    c.font = "58px Georgia";
    for (let i = 1; i <= 60; i++) {
      c.rotate(PI / 30);
      c.fillRect(-2, 335, 4, i % 5 ? 12 : 25);
      if (!(i % 5)) {
        c.save();
        c.translate(0, -285);
        c.rotate((-PI * i) / 30);
        c.fillText(String(i / 5), 0, 20);
        c.restore();
      }
    }
    c.font = "italic 28px Georgia";
    c.fillText("Aurora", 0, 140);
    c.strokeStyle = "#4d2c0d";
    for (const r of [326, 355, 360]) {
      c.beginPath();
      c.arc(0, 0, r, 0, 2 * PI);
      c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, 24, 0, PI * 2);
    c.fill();
    grain(c, 13);
  });
}

export function candle(c: Craft, g: T.Group, x: number, y: number, z: number, h: number, r = 0.055) {
  cyl(g, c.solid(0xffe0a0), x, y + h / 2, z, r, h, r, 20);
  cyl(g, c.warm, x, y + h, z, r * 0.97, 0.014);
  orb(g, c.lamp, x, y + h + 0.048, z, 0.019, 0.05, 0.019, 9);
  c.glow(g, x, y + h + 0.044, z, 0.68);
  c.shadow(g, x, y + 0.001, z, r * 3.5, r * 3.5);
}

function flame(g: T.Group) {
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { seconds: { value: 0 } },
    vertexShader: `varying vec2 vUv;
      void main(){
        vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
    uniform float seconds;
    varying vec2 vUv;
    float hash(vec2 p) {
      p=fract(p*vec2(.1031,.103));
      p+=dot(p,p.yx+33.33);
      return fract((p.x+p.y)*p.x);
    }
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                 mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    void main(){
      vec2 p=vUv;
      float t=seconds*1.45;
      vec2 q=vec2(p.x*9.,p.y*2.6-t*2.);
      q.x+=1.15*noise(q*.96+vec2(t*.1,.0))-0.63;
      float n=.62*noise(q)+.27*noise(q*2.1)+.11*noise(q*4.2);
      float d=abs(p.x-.5)*2.;
      float v=(.74+n*1.32)-p.y*1.43-d*d*.53-0.72;
      float core=smoothstep(.03,.55,v);
      float alpha=smoothstep(-.12,.07,v)*(1.-smoothstep(.64,1.,d))*smoothstep(0.,.09,p.y)*(1.-smoothstep(.77,1.,p.y));
      gl_FragColor=vec4(1.,.13+core*.76,core*core*.46,alpha);
    }`,
  });
  plane(g, mat, 0, 0.805, 0.728, 2.14, 1.06);
  const b = plane(g, mat, 0, 0.6, 0.854, 1.64, 0.65);
  b.rotation.y = PI;
  return mat;
}

function mantelGreens(c: Craft, p: T.Group) {
  const leaves = [0x17412c, 0x1c3521, 0x305137, 0x204633].map((m) => c.solid(m));
  for (let i = 0; i < 180; i++) {
    const x = (i / 180 - 0.5) * 3.06;
    const y = 1.64 - 0.2 * Math.sin((x + 1.53) * 2.04) ** 2;
    const z = 1.004 + c.rnd() * 0.06;
    const leaf = orb(p, leaves[i % 4], x, y, z, 0.038, 0.13, 0.04, 6);
    leaf.rotation.z = c.rnd() * 2.5 - 1.25;
    leaf.rotation.x = c.rnd();
    if (i % 6 === 3) {
      orb(p, c.lamp, x, y, 1.15, 0.023, 0.023, 0.023, 7);
      c.glow(p, x, y, 1.15, 0.31);
    }
    if (i % 10 === 1) orb(p, i % 20 ? c.solid(0xab1012) : c.brass, x + 0.044, y - 0.04, 1.126, 0.052);
  }
}

export function hearth(c: Craft, root: T.Group) {
  const g = group(root, 4.41, 0, -1.84, -0.85);
  const r = random(802);
  const stone = canvas(256, 128, (ctx) => {
    ctx.fillStyle = "#d9d4d1";
    ctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 2000; i++) {
      ctx.fillStyle = r() > 0.5 ? "#fff9ed16" : "#130c0610";
      ctx.beginPath();
      ctx.ellipse(r() * 256, r() * 128, r() * 16, r() * 5, r() - 0.5, 0, PI * 2);
      ctx.fill();
    }
    grain(ctx, 46);
  });
  const mats = [0x978779, 0x786b5e, 0x746359, 0x8f8074, 0xaf9d8a, 0x907f6a, 0xb9a799, 0x72645b].map(
    (color) =>
      new T.MeshPhongMaterial({ color, map: stone, bumpMap: stone, bumpScale: 0.012, specular: 0x11100e }),
  );
  const block = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    const b = box(g, mats[Math.floor(r() * mats.length)], x, y, z, w, h, d, 0.024 + r() * 0.033);
    b.rotation.z = r() * 0.028 - 0.014;
  };
  box(g, c.solid(0x41332b), 0, 1.94, -0.11, 2.95, 3.86, 1.2);
  for (let i = 0; i < 15; i++) {
    let x = -1.5;
    const h = 0.262,
      y = 1.49 + i * h;
    if (y > 4.96) break;
    while (x < 1.45) {
      let w = 0.42 + r() * 0.48;
      if (1.5 - x - w < 0.27) w = 1.5 - x;
      block(x + w * 0.5, y, 0.19, w - 0.008, h - 0.005, 0.81 + r() * 0.12);
      x += w;
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) block(s * 1.285, 0.16 + i * 0.29, 0.34, 0.49, 0.285, 1.22 + r() * 0.08);
    for (let i = 0; i < 18; i++) block(s * 1.44, 0.139 + i * 0.267, -0.34, 0.22, 0.263, 1.57);
  }
  box(g, c.black, 0, 0.76, 0.16, 2.1, 1.43, 0.066);
  box(g, c.black, 0, 1.33, 0.45, 2.18, 0.23, 0.8);
  box(g, c.brass, 0, 1.26, 0.87, 2.16, 0.044, 0.044);
  box(g, c.black, 0, 0.13, 0.42, 3.44, 0.23, 2, 0.048);
  for (let j = 0; j < 5; j++) block(-1.36 + 0.68 * j, 0.231, 0.58, 0.68, 0.169, 1.68);
  c.shadow(g, 0, 0.033, 0.95, 5.1, 2.54);
  box(g, c.dark, 0, 1.54, 0.5, 3.37, 0.25, 1.02, 0.027);
  box(g, c.oak, 0, 1.675, 0.47, 3.46, 0.055, 1.15, 0.01);
  mantelGreens(c, g);
  for (const s of [-1, 1]) {
    for (let j = 0; j < 4; j++)
      candle(c, g, s * (0.83 + j * 0.149), 1.706, 0.85 + r() * 0.12, 0.15 + r() * 0.28, 0.05 + r() * 0.025);
    rod(g, c.black, [s * 0.95, 0.31, 0.89], [s * 0.95, 0.68, 0.89], 0.034);
    orb(g, c.brass, s * 0.95, 0.69, 0.89, 0.06);
  }
  for (let i = 0; i < 3; i++)
    rod(g, c.black, [-0.96, 0.32 + i * 0.09, 0.89], [0.96, 0.32 + i * 0.09, 0.89], 0.015);
  for (let j = 0; j < 7; j++) {
    const x = (r() - 0.5) * 0.52,
      y = 0.35 + r() * 0.16,
      z = 0.42 + r() * 0.36;
    rod(
      g,
      c.timber(j % 2 ? 0x321e18 : 0x5d3621),
      [x - 0.59, y, z],
      [x + 0.59, 0.36 + r() * 0.25, 1.15 - z],
      0.09,
      9,
    );
  }
  for (let j = 0; j < 62; j++)
    orb(
      g,
      j % 4 ? c.solid(0x7a331a) : c.warm,
      (r() - 0.5) * 1.85,
      0.34 + r() * 0.055,
      0.33 + r() * 0.52,
      0.05,
      0.03,
      0.055,
      6,
    );
  const fire = flame(g);
  const bounce = light(g, 0xff6916, 0, 0.78, 1.15, 5.6, 5);
  c.glow(g, 0, 0.68, 1, 2.85, 0xff6611);
  ring(g, c.dark, 0, 2.575, 0.73, 0.535, 0.061);
  ring(g, c.brass, 0, 2.575, 0.78, 0.5, 0.025);
  mesh(
    g,
    new T.CircleGeometry(0.506, 80),
    new T.MeshBasicMaterial({ map: dial(), color: 0xffd499 }),
    0,
    2.575,
    0.775,
  );
  const hands = [
    [0.42, 11, 295],
    [0.04, 16, 210],
    [-1.55, 3, 264],
  ].map(([angle, width, len], i) => {
    const scale = 0.506 / 384;
    const shape = new T.Shape();
    shape.moveTo(-width * scale, -55 * scale);
    shape.lineTo(-width * scale, len * 0.72 * scale);
    shape.lineTo(0, len * scale);
    shape.lineTo(width * scale, len * 0.72 * scale);
    shape.lineTo(width * scale, -55 * scale);
    shape.closePath();
    const hand = mesh(
      g,
      new T.ShapeGeometry(shape),
      new T.MeshBasicMaterial({ color: i === 2 ? 0x962619 : 0x28190c }),
      0,
      2.575,
      0.781 + i * 0.002,
    );
    hand.userData.mobile = true;
    return { hand, angle };
  });
  orb(g, c.brass, 0, 2.575, 0.793, 0.032);
  const switchGroup = group(g, -1.305, 1.032, 1.066);
  box(switchGroup, c.brass, 0, 0, 0, 0.243, 0.36, 0.052, 0.025);
  box(switchGroup, c.black, 0, 0, 0.03, 0.173, 0.26, 0.03, 0.012);
  for (const s of [-1, 1]) orb(switchGroup, c.dark, 0, 0.153 * s, 0.027, 0.013);
  const rocker = box(switchGroup, c.solid(0xffefcb), 0, 0, 0.057, 0.125, 0.21, 0.06, 0.01);
  rocker.userData.mobile = true;
  const lamp = orb(switchGroup, c.lamp, 0, 0, 0.09, 0.026, 0.009, 0.006);
  lamp.userData.mobile = true;
  return {
    switchGroup,
    rocker,
    set: (on: boolean) => {
      rocker.rotation.x = on ? 0.28 : -0.28;
      lamp.visible = on;
    },
    update: (t: number, celebration: number) => {
      for (const { hand, angle } of hands) hand.rotation.z = angle * (1 - celebration);
      fire.uniforms.seconds.value = t;
      bounce.intensity = 5.3 + Math.sin(t * 11) * 0.46 + Math.sin(t * 27.3) * 0.24 + Math.sin(t * 6.2) * 0.62;
    },
  };
}
