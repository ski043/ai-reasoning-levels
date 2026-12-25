import * as T from "three";
import { sin, cos, tau, painted, random, type lighting } from "./craft";

type Canvas = CanvasRenderingContext2D;
function disc(c: Canvas, x: number, y: number, r: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}
function mist(c: Canvas, x: number, y: number, r: number, color: string) {
  const halo = c.createRadialGradient(x, y, 0, x, y, r);
  halo.addColorStop(0, color);
  halo.addColorStop(1, color.slice(0, 7) + "00");
  disc(c, x, y, r, halo);
}
function poly(c: Canvas, fill: string, ...coords: number[]) {
  c.fillStyle = fill;
  c.beginPath();
  for (let i = 0; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1]);
  c.closePath();
  c.fill();
}

function moonlight() {
  const rand = random(917);
  return painted(688, 688, (c) => {
    c.translate(421, 633);
    mist(c, -77, -289, 329, "#59caff91");
    mist(c, -77, -289, 180, "#68d7ffe0");
    mist(c, -77, -289, 106, "#e0fbff");
    const moon = c.createLinearGradient(-84, -360, -61, -190);
    moon.addColorStop(0, "#fffbe1");
    moon.addColorStop(1, "#d6f7fd");
    disc(c, -77, -289, 73, moon);
    c.save();
    c.clip();
    for (let i = 0; i < 250; i++)
      disc(c, -77 + (rand() - 0.5) * 160, -289 + (rand() - 0.5) * 160, rand() ** 4 * 17, "#96cfe213");
    c.restore();
  });
}

function valley() {
  let rand = random(11328);
  return painted(3840, 2048, (c) => {
    c.translate(1920, 1024);
    const sky = c.createLinearGradient(0, -780, 0, 110);
    for (const [stop, color] of [
      [0, "#030f2b"],
      [0.36, "#0a2257"],
      [0.6, "#23549a"],
      [0.78, "#4b9cd1"],
      [0.93, "#f5bbc0"],
      [1, "#f2ca9f"],
    ] as const)
      sky.addColorStop(stop, color);
    c.fillStyle = sky;
    c.fillRect(-1920, -1024, 3840, 2048);
    for (let i = 0; i < 3700; i++) {
      const x = rand() * 3840 - 1920,
        y = -rand() * 970,
        r = 0.22 + rand() ** 5 * 1.8;
      disc(c, x, y, r, "#e3fbff");
      if (r > 1.82) {
        mist(c, x, y, 10, "#b8f4ff92");
        poly(c, "#eeffff", x - 1, y, x, y - 7, x + 1, y, x, y + 7);
        poly(c, "#eeffff", x - 6, y, x, y - 1, x + 6, y, x, y + 1);
      }
    }
    // Keep the terrain independent of the star field.
    rand = random(162841);
    for (let i = 0; i < 52; i++) {
      c.save();
      c.translate(rand() * 3840 - 1920, -rand() * 210);
      c.scale(1, 0.06 + rand() * 0.06);
      mist(c, 0, 0, 80 + rand() * 370, "#ffbfce37");
      c.restore();
    }

    // Snow faces cut into each ridge. Each peak has a sunlit and a blue face.
    function mountain(x: number, y: number, w: number, layer: number) {
      const end = 129,
        h = end - y;
      const colors = [
        ["#5688c0", "#85acd9", "#ddedfd", "#a6c5ee"],
        ["#274f86", "#4779ac", "#c2e8ff", "#76a7d7"],
        ["#133661", "#255892", "#92bdea", "#487fba"],
      ][layer];
      const middle = (v: number) => x + v * w * 0.1 + sin(v * 18 + 1) * w * v * 0.055;
      for (const side of [-1, 1]) {
        const edge = [x, y],
          snow = [x, y],
          cut = [x, y];
        const count = 88;
        for (let i = 1; i <= count; i++) {
          const v = i / count,
            py = y + h * v;
          const px = x + side * w * (v + sin(v * 25) * 0.023 + sin(v * 57) * 0.01 + rand() * 0.021);
          const k = middle(v) + rand() * 8;
          edge.push(px, py);
          cut.unshift(k, py);
          const amount = rand() ** 2;
          snow.push(k + (px - k) * (0.1 + amount * 0.9), py + amount * 27 * v);
        }
        poly(c, colors[side === 1 ? 0 : 1], ...edge, ...cut);
        const crest = edge.slice(0, 62);
        for (let i = 58; i >= 0; i -= 2) crest.push(snow[i], snow[i + 1] + rand() ** 3 * h * 0.22);
        poly(c, colors[side === 1 ? 3 : 2], ...crest);
        for (let j = 0; j < 200; j++) {
          const v = rand() ** 1.6,
            py = y + v * h;
          const px = middle(v) + side * rand() * 0.93 * w * v;
          const span = (rand() ** 2 * 0.35 + 0.03) * h;
          const lean = ((side * span * w) / h) * (0.2 + rand());
          const b = rand() * 6;
          poly(
            c,
            colors[v < 0.32 && rand() > 0.34 ? (side === 1 ? 3 : 2) : side === 1 ? 1 : 0] + "b6",
            px,
            py,
            px + lean * 0.4 - b,
            py + span * 0.46,
            px + lean,
            py + span,
            px + lean * 0.44 + b,
            py + span * 0.41,
          );
        }
      }
    }
    for (let i = -2050; i < 2200; i += 151) mountain(i, -48 - rand() * 120, 260 + rand() * 200, 0);
    for (const [x, y, w] of [
      [-1640, -214, 530],
      [-1140, -260, 560],
      [-680, -168, 390],
      [-360, -212, 359],
      [110, -132, 340],
      [241, -220, 350],
      [555, -182, 300],
      [990, -123, 460],
      [1200, -244, 550],
      [1660, -185, 471],
    ])
      mountain(x, y, w, 1);
    for (const [x, y, w] of [
      [-1050, -165, 570],
      [-524, -136, 481],
      [480, -152, 364],
      [697, -180, 610],
      [1540, -125, 591],
    ])
      mountain(x, y, w, 2);
    for (let i = 0; i < 8; i++) {
      c.save();
      c.translate(-1800 + i * 510, 13);
      c.scale(1, 0.24);
      mist(c, 0, 0, 469, "#aed6ff85");
      c.restore();
    }
    function pine(x: number, y: number, h: number, tint: string, snow: string) {
      const w = h * (0.125 + rand() * 0.092);
      poly(c, tint, x - w * 0.7, y, x, y - h, x + w * 0.7, y);
      const groups = h > 80 ? 13 : 6;
      for (let i = 0; i < groups; i++) {
        const v = i / groups,
          a = x + (v + 0.25) * w * (0.82 + rand() * 0.42),
          b = x - (v + 0.25) * w * (0.77 + rand() * 0.49);
        const z = y + h * (v * 0.92 - 0.79);
        const t = z - h * 0.21;
        const dy = h * (0.07 + 0.06 * rand());
        poly(c, tint, b, z, x, t, a, z + dy * 0.12, x, z - h * 0.098);
        if (h > 16) {
          const l = b + (x - b) * 0.11,
            r = a - (a - x) * 0.08;
          poly(
            c,
            snow,
            l,
            z - dy * 0.29,
            x,
            t,
            r,
            z - dy * 0.33,
            x + (r - x) * 0.41,
            z - dy,
            x,
            z - dy * 1.39,
            x - (x - l) * 0.45,
            z - dy * 0.77,
            x - (x - l) * 0.43,
            z - dy,
          );
        }
      }
    }
    for (let j = 0; j < 5; j++) {
      const ridge = (x: number) => 36 + j * 37 + sin(x * 0.007 + j * 2) * 37 + sin(x * 0.012) * 11;
      const coords = [-1920, 1050];
      for (let x = -1920; x <= 1930; x += 10) coords.push(x, ridge(x));
      poly(c, ["#416498", "#6d9acd", "#83b2df", "#6292bf", "#396598"][j], ...coords, 1930, 1050);
      for (let x = -1920; x < 1920; x += 3 + j)
        pine(x, ridge(x) + 5, (rand() ** 2 + 0.46) * (12 + j * 14), "#143767", "#527eae");
      if (j === 2) {
        for (let i = 0; i < 390; i++) {
          const x = rand() * 3800 - 1900;
          const y = ridge(x) + rand() * 51;
          disc(c, x, y, rand() * 2.7, "#ffe4a8");
          mist(c, x, y, 13, "#ffbb3277");
        }
      }
    }
    const hill = (x: number) => 153 + sin(x / 119) * 28 + sin(x / 49) * 13;
    const slope = [-1920, 1040];
    for (let x = -1920; x <= 1930; x += 10) slope.push(x, hill(x));
    poly(c, "#86b4e6", ...slope, 1930, 1040);
    function house(x: number, y: number, w: number, church = false) {
      const h = w * (church ? 1.44 : 0.48);
      y -= h;
      c.fillStyle = "#294674";
      c.fillRect(x - w / 2, y, w, h);
      poly(c, "#254066", x - w * 0.54, y + 3, x - w * 0.22, y - h * 0.63, x + w * 0.54, y + 3);
      poly(
        c,
        "#daebfc",
        x - w * 0.65,
        y,
        x - w * 0.24,
        y - w * 0.48,
        x + w * 0.26,
        y - w * 0.48,
        x + w * 0.64,
        y,
        x - w * 0.07,
        y,
        x - w * 0.24,
        y - w * 0.32,
        x - w * 0.5,
        y + 2,
      );
      if (church) {
        c.fillStyle = "#254066";
        c.fillRect(x - w * 0.25, y - h * 0.46, w * 0.5, h * 0.66);
        poly(c, "#1d3654", x - w * 0.36, y - h * 0.41, x, y - h * 1.37, x + w * 0.35, y - h * 0.41);
        poly(c, "#c1defd", x - w * 0.36, y - h * 0.41, x, y - h * 1.37, x - w * 0.19, y - h * 0.41);
        disc(c, x, y - h * 1.36, 3, "#ffe29c");
        disc(c, x, y - h * 0.23, w * 0.12, "#ffe19d");
      }
      for (let i = 0; i < 4; i++) {
        const xx = x + w * (i * 0.22 - 0.33);
        c.fillStyle = "#ffdf8c";
        c.fillRect(xx, y + h * 0.22, w * 0.095, h * 0.46);
        mist(c, xx, y + h * 0.4, w * 0.58, "#ff9b2da9");
      }
      c.fillStyle = "#4673a7";
      c.fillRect(x - w * 0.54, y + h, w * 1.3, 3);
    }
    for (let i = 0; i < 320; i++) {
      const x = rand() * 3840 - 1920,
        y = hill(x) + rand() * 106 + 11;
      c.fillStyle = rand() > 0.52 ? "#d1eafa50" : "#22518e60";
      c.beginPath();
      c.ellipse(x, y, rand() * 42 + 4, 1 + rand() * 3, 0.04 * sin(x), 0, tau);
      c.fill();
    }
    for (let x = -1930; x < 1940; x += 19 + rand() * 28) {
      const y = hill(x) + rand() * 37 + 16;
      if (Math.abs(x + 49) > 48 && rand() > 0.14) {
        const w = rand() * 39 + 23;
        house(x, y, w);
        if (rand() > 0.47) {
          for (let i = 0; i < 12; i++)
            mist(c, x + w * 0.19 + i ** 1.54, y - w * 0.81 - i * 3, 3 + i * 1.23, "#e1f1ff29");
        }
      }
      pine(x - 26, y + 3, 24 + rand() * 42, "#1e4066", "#7394b5");
    }
    house(-49, hill(-49) + 25, 42, true);
    for (let i = 0; i < 48; i++) {
      const x = -47 + sin(i * 0.105) * 55 + 0.57 * i,
        y = hill(-49) + 26 + i * 2.873;
      c.fillStyle = "#cbe0f9";
      c.beginPath();
      c.ellipse(x, y, 6 + i * 0.37, 4, 0, 0, tau);
      c.fill();
      if (i % 5 === 3)
        for (const side of [-1, 1]) {
          const xx = x + (9 + i * 0.41) * side;
          disc(c, xx, y - 3, 2.35, "#fff2b9");
          mist(c, xx, y - 3, 13, "#ffb92deb");
        }
    }
    for (let x = -1940; x < 1990; x += 5 + rand() * 12) {
      const y = 310 + 67 * sin(x * 0.012 + 0.7) + 33 * sin(x * 0.031) + rand() * 45;
      pine(x, y, (rand() ** 2 * 116 + 65) * (0.65 + 0.45 * Math.abs(sin(0.014 * x))), "#143058", "#4a71a2");
    }
    for (let j = 0; j < 4; j++) {
      const edge = (x: number) => 279 + j * 88 + 63 * sin(x * 0.008 - j) + 23 * cos(x * 0.011 + j * 0.4);
      const coords = [-1940, 1080];
      for (let x = -1940; x <= 1940; x += 14) coords.push(x, edge(x));
      poly(c, ["#739ac4", "#5172a3", "#34557f", "#1a3151"][j], ...coords, 1940, 1080);
      for (let x = -1940; x < 1940; x += 12 + rand() * 39 + j * 8) {
        const y = edge(x) + 64 + rand() * 59;
        c.fillStyle = "#0f285673";
        c.beginPath();
        c.ellipse(x + 42, y, 61, 7, -0.061, 0, tau);
        c.fill();
        const w = (48 + rand() ** 1.6 * 160) * (1 + j * 0.36);
        pine(x, y, w, "#0b203e", j > 1 ? "#284d74" : "#416592");
      }
    }
    for (let j = 0; j < 3; j++) {
      const contour = [-1930, 1040];
      for (let x = -1930; x < 1940; x += 35)
        contour.push(x, 514 + 131 * j + sin(x * 0.005 + 2 * j) * 56 + cos(x * 0.013) * 14);
      poly(c, ["#32517b", "#223556", "#142440"][j], ...contour, 1940, 1040);
    }
    for (let i = 0; i < 800; i++) {
      const x = rand() * 3840 - 1920,
        y = 556 + rand() * 455;
      c.fillStyle = "#d9f5ff26";
      c.fillRect(x, y, rand() * 19, rand() * 2);
    }
    for (let x = -1940; x < 1950; x += 50 + rand() * 141)
      pine(x, 996, rand() * 620 + 125, "#08152c", "#1a3258");
  });
}

export function alps(scene: T.Scene, uniforms: ReturnType<typeof lighting>) {
  const tex = valley();
  tex.wrapS = T.MirroredRepeatWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  // An enclosing sphere keeps the horizon continuous, including when guests
  // lean towards the glass and look up or along the carriage.
  const horizon = new T.Mesh(
    new T.SphereGeometry(61, 64, 48),
    new T.ShaderMaterial({
      uniforms: { panorama: { value: tex }, luna: { value: moonlight() } },
      side: T.BackSide,
      vertexShader: `
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying vec3 direction;
      uniform sampler2D panorama, luna;
      void main(){
        vec3 d=normalize(direction);
        float angle=atan(d.x,-d.z);
        float h=d.y/max(.0001,length(d.xz));
        float x=angle*.477465+.5;
        float y=.5+h*.9375;
        vec3 col=texture2D(panorama,vec2(x,y)).rgb;
        vec2 lunar=vec2(angle*1833.+77.,h*1920.-289.)/688.+.5;
        if(all(greaterThan(lunar,vec2(0.)))&&all(lessThan(lunar,vec2(1.)))){
          vec4 glow=texture2D(luna,lunar);
          col=mix(col,glow.rgb,glow.a);
        }
        col=mix(col,vec3(.012,.031,.083),smoothstep(.865,1.03,y));
        col=mix(col,vec3(.033,.068,.133),1.-smoothstep(-.06,.094,y));
        col=pow(col,vec3(1.31,1.23,1.14));
        gl_FragColor=vec4(col,1.);
      }
    `,
    }),
  );
  horizon.position.y = 1.62;
  scene.add(horizon);
  scene.background = new T.Color(0x0a2148);
  const rand = random(3784);
  const snow = new Float32Array(4200 * 3);
  for (let i = 0; i < snow.length; i += 3) {
    snow[i] = rand() * 28 - 14;
    snow[i + 1] = rand() * 14 - 4;
    snow[i + 2] = rand() * 23 - 14;
    if (Math.abs(snow[i]) < 3.52 && snow[i + 2] > -3.7) snow[i + 2] -= 14;
  }
  const flakes = new T.BufferGeometry();
  flakes.setAttribute("position", new T.BufferAttribute(snow, 3));
  const fall = new T.ShaderMaterial({
    uniforms: { time: uniforms.time, magic: uniforms.magic },
    vertexShader: `
      uniform float time, magic;
      varying float k;
      void main() {
        k=fract(position.x*783.3);
        vec3 pt=position;
        pt.y=mod(pt.y - time*(.42+k*.59),14.)-4.;
        pt.x+=sin(pt.y*1.25+position.z+time*.6)*.17;
        vec4 mv=modelViewMatrix*vec4(pt,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp((15.+23.*k+12.*magic)/-mv.z,1.,9.);
      }
    `,
    fragmentShader: `
      varying float k;
      void main(){
        float d=length(gl_PointCoord-0.5);
        gl_FragColor=vec4(.87,.95,1.,(.48+.52*k)*(1.-smoothstep(.12,.5,d)));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const particles = new T.Points(flakes, fall);
  particles.frustumCulled = false;
  scene.add(particles);
}
