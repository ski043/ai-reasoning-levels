import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export function create(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(64, 1, 0.03, 110);
  scene.background = new T.Color(0x063653);
  scene.fog = new T.FogExp2(0x075374, 0.026);
  const pi = Math.PI,
    tau = 2 * pi;
  let seed = 111;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function group(x = 0, y = 0, z = 0, parent: T.Object3D = scene) {
    const g = new T.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }
  function mat(color: number, metalness = 0, roughness = 0.65) {
    return new T.MeshStandardMaterial({ color, metalness, roughness });
  }
  const basic = (color: number) => new T.MeshBasicMaterial({ color });
  function mesh(
    g: T.Object3D,
    geo: T.BufferGeometry,
    m: T.Material,
    x = 0,
    y = 0,
    z = 0,
  ) {
    const o = new T.Mesh(geo, m);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  }
  const sphere = new T.SphereGeometry(1, 28, 18);
  function oval(
    g: T.Object3D,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
  ) {
    const o = mesh(g, sphere, m, x, y, z);
    o.scale.set(a, b, c);
    return o;
  }
  function box(
    g: T.Object3D,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
    r = 0,
  ) {
    return mesh(
      g,
      r ? new RoundedBoxGeometry(a, b, c, 3, r) : new T.BoxGeometry(a, b, c),
      m,
      x,
      y,
      z,
    );
  }
  function cyl(
    g: T.Object3D,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    top = r,
    n = 64,
  ) {
    return mesh(g, new T.CylinderGeometry(top, r, h, n), m, x, y, z);
  }
  function ring(
    g: T.Object3D,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    r: number,
    w: number,
  ) {
    const o = mesh(g, new T.TorusGeometry(r, w, 8, 128), m, x, y, z);
    o.rotation.x = pi / 2;
    return o;
  }
  function texture(draw: (c: CanvasRenderingContext2D) => void) {
    const el = document.createElement("canvas");
    el.width = el.height = 512;
    draw(el.getContext("2d")!);
    const t = new T.CanvasTexture(el);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const soft = texture((c) => {
    const grad = c.createRadialGradient(256, 256, 0, 256, 256, 256);
    grad.addColorStop(0, "white");
    grad.addColorStop(0.28, "#ffffff80");
    grad.addColorStop(1, "#ffffff00");
    c.fillStyle = grad;
    c.fillRect(0, 0, 512, 512);
  });
  function glow(
    g: T.Object3D,
    x: number,
    y: number,
    z: number,
    size: number,
    color: number,
    opacity: number,
  ) {
    const p = new T.Sprite(
      new T.SpriteMaterial({
        map: soft,
        color,
        opacity,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    p.position.set(x, y, z);
    p.scale.setScalar(size);
    g.add(p);
    return p;
  }
  function shadow(
    g: T.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
  ) {
    const o = mesh(
      g,
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({
        map: soft,
        color: 0x120604,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      }),
      x,
      y,
      z,
    );
    o.rotation.x = -pi / 2;
  }
  const wood = mat(0xffffff, 0, 0.38);
  wood.map = texture((c) => {
    for (let j = 0; j < 12; j++) {
      const h = 512 / 12,
        y = j * h;
      c.fillStyle = "hsl(21 46% " + (23 + rand() * 10) + "%)";
      c.fillRect(0, y, 512, h + 1);
      for (let i = 0; i < 350; i++) {
        c.strokeStyle = rand() < 0.5 ? "#ffb06716" : "#21070022";
        c.lineWidth = rand() * 1.4;
        const x = rand() * 620 - 120,
          v = y + rand() * h;
        c.beginPath();
        c.moveTo(x, v);
        c.quadraticCurveTo(x + 80, v + rand() * 5 - 2, x + 220, v);
        c.stroke();
      }
      c.fillStyle = "#190c09";
      c.fillRect(0, y, 512, 1);
      c.fillRect(rand() * 512, y, 1, h);
    }
  });
  wood.map.wrapS = wood.map.wrapT = T.RepeatWrapping;
  wood.map.repeat.set(3, 3);
  wood.map.anisotropy = 8;
  const brass = mat(0xc88b49, 0.56, 0.3),
    bronze = mat(0x42271e, 0.35),
    dark = mat(0x102328, 0.32),
    cream = mat(0xffe8c9),
    rust = mat(0xb64421),
    teal = mat(0x10505a),
    light = basic(0xffdf99);
  const ambient = new T.HemisphereLight(0xfff2e6, 0xb78979, 0.96);
  scene.add(ambient);
  const blue = new T.DirectionalLight(0x85eaff, 2);
  blue.position.set(-3, 6, -8);
  scene.add(blue);
  function point(
    g: T.Object3D,
    x: number,
    y: number,
    z: number,
    power: number,
    d: number,
    color = 0xffac59,
  ) {
    const l = new T.PointLight(color, power, d, 1.6);
    l.position.set(x, y, z);
    g.add(l);
    return l;
  }
  const lights = [point(scene, 0, 4, 1, 17, 10)];
  cyl(scene, wood, 0, -0.09, 0, 6.65, 0.18, 6.65, 144);
  cyl(scene, wood, 0, 5.55, 0, 6.65, 0.2, 6.65, 144);
  for (const y of [0.21, 5.22]) {
    mesh(
      scene,
      new T.CylinderGeometry(6.48, 6.48, 0.48, 144, 1, true),
      dark,
      0,
      y,
      0,
    );
    dark.side = T.DoubleSide;
    for (const offset of [-0.19, 0.19])
      ring(scene, brass, 0, y + offset, 0, 6.44, 0.055);
    ring(scene, light, 0, y + (y < 1 ? -0.08 : 0.08), 0, 6.405, 0.022);
    ring(scene, bronze, 0, y, 0, 6.51, 0.13);
  }
  for (const r of [2.6, 4.9, 5.1, 6.15])
    ring(scene, r === 5.1 ? light : brass, 0, 5.4, 0, r, 0.06);
  for (let i = 0; i < 12; i++) {
    const g = group();
    g.rotation.y = ((i + 0.5) * tau) / 12;
    box(g, dark, 0, 2.75, -6.48, 0.145, 5.35, 0.32, 0.055);
    box(g, brass, 0, 2.75, -6.31, 0.038, 5.32, 0.035);
    for (const y of [0.52, 4.92]) {
      cyl(g, brass, 0, y, -6.46, 0.18, 0.24, 0.18);
      cyl(g, bronze, 0, y, -6.46, 0.19, 0.12);
    }
  }
  const back = mesh(
    scene,
    new T.CylinderGeometry(6.42, 6.42, 5.5, 64, 1, true, -1.05, 2.1),
    wood,
    0,
    2.73,
    0,
  );
  wood.side = T.DoubleSide;
  for (let i = -25; i <= 25; i++) {
    const g = group();
    g.rotation.y = i * 0.04;
    box(g, bronze, 0, 2.7, 6.36, 0.05, 5.4, 0.08);
  }
  const clock = { value: 0 },
    magic = { value: 0 };
  mesh(
    scene,
    new T.SphereGeometry(86, 64, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      uniforms: { t: clock, m: magic },
      vertexShader:
        "varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `varying vec3 v;uniform float t,m;
 void main(){vec3 p=normalize(v);float h=smoothstep(-.32,.65,p.y);
 float x=(p.x-.38*p.y)/(.75+p.y*.48)+.06*sin(p.z*6.+t*.1);
 float a=sin(29.*x+t*.15)+sin(54.*x-t*.21)*.6+sin(103.*x)*.27+sin(238.*x)*.14;
 vec3 c=mix(vec3(.009,.065,.14),vec3(.015,.66,.82),h);
 c+=vec3(.24,.48,.44)*h*h*(.6+a*.31);
 c+=vec3(.01,.065,.09)*exp(-5.*abs(p.y+.06));
 c=mix(c,c.brg,m*.8);gl_FragColor=vec4(c,1.);}`,
    }),
  );
  for (let j = 0; j < 2; j++) {
    const geo = new T.IcosahedronGeometry(1, 1),
      m = mat(j ? 0x062739 : 0x073149);
    const rocks = new T.InstancedMesh(geo, m, 230),
      o = new T.Object3D();
    for (let i = 0; i < 230; i++) {
      const a = rand() * tau,
        r = 12 + rand() * 22,
        h = rand() * 5 + Math.abs(Math.sin(a)) * 6;
      o.position.set(Math.sin(a) * r, -10 - j * 2, Math.cos(a) * r);
      o.rotation.set(rand() * 0.25, rand() * 3, rand() * 0.3);
      o.scale.set(2 + rand() * 4, h, 3);
      o.updateMatrix();
      rocks.setMatrixAt(i, o.matrix);
    }
    scene.add(rocks);
  }
  const dots = new T.BufferGeometry(),
    coords = [];
  for (let i = 0; i < 3900; i++) {
    const a = rand() * tau,
      r = 7 + rand() * 22;
    coords.push(Math.sin(a) * r, rand() * 22 - 10, Math.cos(a) * r);
  }
  dots.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
  const snow = new T.Points(
    dots,
    new T.PointsMaterial({
      size: 0.065,
      map: soft,
      color: 0xafffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  scene.add(snow);
  const jellies: T.Group[] = [];
  function jelly(x: number, y: number, z: number, size: number, angle: number) {
    const g = group(x, y, z);
    g.scale.setScalar(size);
    g.rotation.z = angle;
    g.userData = { y, angle, size };
    jellies.push(g);
    const bell = new T.SphereGeometry(1, 96, 40, 0, tau, 0, pi * 0.57);
    const pos = bell.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i)),
        b = bell.attributes.uv.getY(i);
      pos.setY(i, pos.getY(i) * 0.72 + 0.048 * Math.sin(a * 16) * (1 - b) ** 5);
    }
    mesh(
      g,
      bell,
      new T.ShaderMaterial({
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `varying vec2 u;varying float f;void main(){u=uv;vec4 p=modelViewMatrix*vec4(position,1.);f=abs(dot(normalize(normalMatrix*normal),normalize(p.xyz)));gl_Position=projectionMatrix*p;}`,
        fragmentShader: `varying vec2 u;varying float f;void main(){
 float rib=pow(.5+.5*cos(u.x*100.53+sin(u.y*6.)*.8),12.);
 float lace=pow(.5+.5*cos(u.x*402.+sin(u.y*28.)*1.4),4.);
 float a=.12+.42*pow(1.-f,2.)+.65*exp(-u.y*19.)+.22*rib+.14*lace*(1.-u.y);
 gl_FragColor=vec4(mix(vec3(1.,.16,.05),vec3(1.,.74,.53),a*.78),a*.83);}`,
      }),
    );
    glow(g, 0, 0.18, 0, 3.6, 0xff6040, 0.46);
    glow(g, 0, 0.08, 0, 1.5, 0xff8744, 0.66);
    const lines: number[] = [],
      ribbons: number[] = [];
    for (let i = 0; i < 48; i++) {
      const a = rand() * tau,
        r = i < 9 ? rand() * 0.46 : 0.6 + rand() * 0.35,
        len = i < 9 ? 1.1 + rand() * 1.6 : 1 + rand() * 3.25;
      const vertex = (k: number, side: number) => {
        const u = k / 72,
          v = u * len,
          w = side * 0.088 * (1 - u) * (0.92 + 0.58 * Math.sin(v * 26 + a));
        return [
          Math.cos(a) * r * (1 - u * 0.56) +
            0.16 * Math.sin(v * 3 + a) * u +
            0.1 * Math.sin(v * 5) +
            w +
            v * v * 0.047,
          -0.09 - v,
          Math.sin(a) * r + 0.12 * Math.cos(v * 5 + a) + w * Math.sin(v * 12),
        ];
      };
      for (let k = 0; k < 72; k++) {
        if (i < 9)
          ribbons.push(
            ...vertex(k, -1),
            ...vertex(k, 1),
            ...vertex(k + 1, 1),
            ...vertex(k, -1),
            ...vertex(k + 1, 1),
            ...vertex(k + 1, -1),
          );
        else lines.push(...vertex(k, 0), ...vertex(k + 1, 0));
      }
    }
    function geo(data: number[]) {
      const b = new T.BufferGeometry();
      b.setAttribute("position", new T.Float32BufferAttribute(data, 3));
      return b;
    }
    const sway = `vec3 transformed=position;transformed.x+=.085*position.y*sin(t*1.1+position.y*2.2);`;
    const rm = new T.MeshBasicMaterial({
      color: 0xff875e,
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const lm = new T.LineBasicMaterial({
      color: 0xffac84,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    for (const m of [rm, lm])
      m.onBeforeCompile = (s) => {
        s.uniforms.t = clock;
        s.vertexShader =
          "uniform float t;\n" +
          s.vertexShader.replace("#include <begin_vertex>", sway);
      };
    mesh(g, geo(ribbons), rm);
    g.add(new T.LineSegments(geo(lines), lm));
  }
  jelly(0.6, 3.75, -10.4, 1.47, -0.32);
  jelly(-5.6, 3, -13, 0.78, 0.32);
  jelly(7.4, 4.15, -11, 0.66, -0.48);
  jelly(4.85, 1.5, -13, 0.41, 0.2);
  jelly(-9, 5, -12, 0.46, -0.15);
  jelly(-13, 3, 0, 1.35, 0.3);
  jelly(12, 2.9, 2, 1.1, -0.3);
  const school = group();
  const fishmat = basic(0x07536a);
  const fishGeo = new T.BufferGeometry();
  fishGeo.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      [
        -0.42, 0, 0, 0.12, 0.16, 0, 0.5, 0, 0, -0.42, 0, 0, 0.1, -0.13, 0, 0.5,
        0, 0, -0.28, 0, 0, -0.57, 0.19, 0, -0.57, -0.16, 0,
      ],
      3,
    ),
  );
  fishmat.side = T.DoubleSide;
  for (let i = 0; i < 86; i++) {
    const x = rand() * 15 - 7;
    const f = mesh(
      school,
      fishGeo,
      fishmat,
      x - 4,
      2.6 + Math.sin(x * 0.38) * 1.7 + (rand() - 0.5) * 2,
      -17 - rand() * 4,
    );
    f.scale.setScalar(0.14 + rand() * 0.39);
    f.rotation.z = 0.3 * Math.cos(x * 0.38);
  }
  const rug = group(0.25, 0, 0.4);
  const weave = mat(0x16434a);
  weave.bumpMap = texture((c) => {
    for (let i = 0; i < 512; i++) {
      c.fillStyle = i % 2 ? "#888" : "#333";
      c.fillRect(0, i, 512, 1);
    }
  });
  weave.bumpScale = 0.014;
  cyl(rug, weave, 0, 0.021, 0, 3.12, 0.04, 3.12, 120);
  for (const r of [2.65, 2.7, 2.94, 3.03, 3.09])
    ring(rug, brass, 0, 0.044, 0, r, 0.012);
  for (let i = 0; i < 72; i++) {
    const a = (i * tau) / 72;
    const o = box(
      rug,
      brass,
      Math.sin(a) * 2.82,
      0.044,
      Math.cos(a) * 2.82,
      0.015,
      0.006,
      0.14,
    );
    o.rotation.y = a + 0.5;
  }
  const bed = group(-3.12, 0, 0.04);
  bed.rotation.y = 1.27;
  shadow(bed, 0, 0.054, 0, 7.4, 7);
  shadow(bed, 0, 0.057, 0, 6.5, 6.5);
  box(bed, bronze, 0, 0.27, 0, 3.88, 0.42, 3.95, 0.17);
  box(bed, brass, 0, 0.47, 0, 3.97, 0.06, 4, 0.03);
  box(bed, wood, 0, 0.56, 0, 4.04, 0.17, 4.1, 0.08);
  box(bed, cream, 0, 0.82, 0, 3.84, 0.45, 3.91, 0.19);
  box(bed, bronze, 0, 1.15, -1.93, 4.25, 2.21, 0.22, 0.11);
  for (let i = -8; i <= 8; i++)
    box(bed, teal, i * 0.238, 1.25, -1.8, 0.25, 1.84, 0.24, 0.117);
  box(bed, brass, 0, 2.19, -1.78, 4.13, 0.042, 0.065, 0.02);
  box(bed, cream, 0, 1.04, 0.45, 3.98, 0.36, 3.14, 0.17);
  box(bed, rust, 0, 1.205, 1.33, 4.04, 0.16, 1.07, 0.079);
  for (const z of [0.91, 0.96, 1.71, 1.76])
    box(bed, brass, 0, 1.287, z, 3.98, 0.009, 0.02);
  for (const side of [-1, 1]) {
    const p = box(bed, cream, side * 0.9, 1.42, -1.21, 1.73, 0.94, 0.42, 0.205);
    p.rotation.x = -0.34;
    const q = box(bed, cream, side * 0.83, 1.32, -0.8, 1.57, 0.64, 0.45, 0.21);
    q.rotation.x = -0.46;
    const pillow = box(
      bed,
      side === 1 ? teal : rust,
      side * 0.59,
      1.42,
      -0.44,
      0.91,
      0.84,
      0.36,
      0.17,
    );
    pillow.rotation.z = side * 0.12;
    pillow.rotation.x = -0.29;
  }
  const lamps: T.Group[] = [];
  function lamp(x: number, z: number) {
    const g = group(x, 0, z);
    lamps.push(g);
    shadow(g, 0, 0.055, 0, 2.6, 2.6);
    cyl(g, wood, 0, 0.49, 0, 0.54, 0.94);
    cyl(g, brass, 0, 0.96, 0, 0.58, 0.06);
    cyl(g, bronze, 0, 1.04, 0, 0.29, 0.1);
    oval(g, brass, 0, 1.32, 0, 0.215, 0.32, 0.215);
    const shade = new T.CylinderGeometry(0.31, 0.49, 0.62, 96, 1, true);
    const p = shade.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = (i % 97) % 2 ? 1.049 : 1;
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    const silk = mat(0xffb766);
    silk.side = T.DoubleSide;
    silk.emissive.set(0xffb351);
    silk.emissiveIntensity = 1.6;
    mesh(g, shade, silk, 0, 1.83, 0);
    ring(g, brass, 0, 1.52, 0, 0.5, 0.018);
    ring(g, brass, 0, 2.14, 0, 0.32, 0.014);
    const halo = glow(g, 0, 1.8, 0.08, 3.55, 0xff9b39, 0.47);
    g.userData = { silk, halo };
    lights.push(point(g, 0, 1.58, 0, 6, 4.7));
  }
  lamp(-3.86, -3.32);
  lamp(4.71, -1.83);
  lamp(-4, 3.18);
  function chair(x: number, z: number, angle: number) {
    const g = group(x, 0, z);
    g.rotation.y = angle;
    shadow(g, 0, 0.054, 0, 4.4, 4.4);
    shadow(g, 0, 0.015, 0, 3.7, 3.6);
    cyl(g, bronze, 0, 0.22, 0, 0.73, 0.36, 0.62);
    cyl(g, brass, 0, 0.14, 0, 0.75, 0.065);
    box(g, rust, 0, 0.54, 0, 1.94, 0.55, 1.8, 0.265);
    box(g, rust, 0, 1.17, -0.68, 1.94, 1.61, 0.6, 0.29).rotation.x = -0.22;
    for (let i = -3; i <= 3; i++)
      box(g, rust, i * 0.226, 1.31, -0.4, 0.24, 1.24, 0.23, 0.11).rotation.x =
        -0.22;
    for (const s of [-1, 1])
      box(g, rust, s * 0.88, 0.92, 0.04, 0.4, 0.75, 1.75, 0.198);
    box(g, cream, 0, 0.81, 0.13, 1.46, 0.29, 1.39, 0.14);
    const p = box(g, teal, 0.17, 1.21, -0.06, 0.84, 0.82, 0.34, 0.16);
    p.rotation.z = -0.23;
    p.rotation.x = -0.29;
  }
  chair(3.12, -1.31, -0.75);
  chair(3.58, 2.47, -2.08);
  const table = group(2.39, 0, 0.74);
  shadow(table, 0, 0.055, 0, 3.2, 3.2);
  shadow(table, 0, 0.06, 0, 1.8, 1.8);
  cyl(table, brass, 0, 0.12, 0, 0.48, 0.1);
  cyl(table, bronze, 0, 0.45, 0, 0.31, 0.65, 0.14);
  cyl(table, brass, 0, 0.81, 0, 0.8, 0.08);
  cyl(table, wood, 0, 0.866, 0, 0.78, 0.05);
  for (let i = 0; i < 2; i++) {
    const g = group(0.18, 0.94 + i * 0.106, 0.12, table);
    g.rotation.y = i * 0.36;
    box(g, i ? teal : rust, 0, 0, 0, 0.48, 0.105, 0.65, 0.014);
    box(g, cream, 0, 0, 0.012, 0.47, 0.081, 0.645);
    box(g, brass, 0, 0.054, 0, 0.26, 0.005, 0.038);
  }
  const red = group(-0.36, 0.9, -0.14, table);
  cyl(red, brass, 0, 0.065, 0, 0.18, 0.13);
  cyl(red, dark, 0, 0.133, 0, 0.15, 0.025);
  oval(red, basic(0xff1c12), 0, 0.148, 0, 0.128, 0.09, 0.128);
  glow(red, 0, 0.22, 0, 0.58, 0xff1500, 0.48);
  function palm(x: number, z: number) {
    const g = group(x, 0, z);
    cyl(g, teal, 0, 0.5, 0, 0.37, 1, 0.57);
    ring(g, brass, 0, 1, 0, 0.56, 0.034);
    cyl(g, bronze, 0, 1, 0, 0.54, 0.015);
    for (let i = 0; i < 29; i++) {
      const a = rand() * tau,
        h = 1.6 + rand() * 2.1,
        r = 3.45 - h * 0.85 + rand() * 0.4;
      const leaf = group(0, 0.94, 0, g);
      leaf.rotation.y = a;
      const geo = new T.PlaneGeometry(1, 1, 2, 18),
        p = geo.attributes.position;
      for (let j = 0; j < p.count; j++) {
        const v = p.getY(j) + 0.5;
        p.setXYZ(
          j,
          p.getX(j) * Math.sin(pi * v) * 0.42,
          h * v - 0.9 * v ** 4,
          r * v ** 1.65 + Math.abs(p.getX(j)) * 0.09,
        );
      }
      const color = mat([0x31684a, 0x154637, 0x477447][i % 3]);
      color.side = T.DoubleSide;
      geo.computeVertexNormals();
      mesh(leaf, geo, color);
    }
  }
  palm(4.56, 1.08);
  palm(-4.93, -2.55);
  palm(2, 5);
  const ray = group();
  const skin = mat(0x122442);
  skin.side = T.DoubleSide;
  skin.emissive.set(0x291948);
  const wing = new T.PlaneGeometry(1, 1, 64, 32),
    wp = wing.attributes.position;
  for (let i = 0; i < wp.count; i++) {
    const a = wp.getX(i) * 2,
      b = wp.getY(i),
      v = Math.abs(a);
    wp.setXYZ(
      i,
      a * 4.6,
      0.55 * (1 - v) * Math.cos(b * pi),
      b * (4.8 * (1 - v) ** 2 + 0.06) + 1.13 * v,
    );
  }
  wing.computeVertexNormals();
  const wingMat = skin.clone();
  wingMat.onBeforeCompile = (s) => {
    s.uniforms.t = clock;
    s.vertexShader =
      "uniform float t;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "vec3 transformed=position;transformed.y+=position.x*position.x*.092*sin(t*2.6+abs(position.x)*.48);",
      );
  };
  wingMat.map = texture((c) => {
    c.fillStyle = "#423c81";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 800; i++) {
      c.fillStyle = "#bbffff";
      c.beginPath();
      c.arc(rand() * 512, rand() * 512, rand() * 3, 0, tau);
      c.fill();
    }
  });
  wingMat.emissiveMap = wingMat.map;
  wingMat.emissive.set(0x71edff);
  mesh(ray, wing, wingMat);
  oval(ray, skin, 0, 0.08, 0, 0.96, 0.46, 2.28);
  for (const s of [-1, 1]) {
    oval(ray, skin, s * 0.62, 0.1, -1.94, 0.23, 0.24, 1).rotation.y = -s * 0.22;
    glow(ray, s * 0.81, 0.23, -1.47, 0.72, 0x80ffff, 1);
  }
  oval(ray, skin, 0, 0, 3.58, 0.064, 0.06, 3);
  let yaw = 0,
    pitch = -0.13,
    lit = true,
    start = -100,
    drag = false,
    moved = 0,
    lastX = 0,
    lastY = 0;
  const keys = new Set<string>();
  function reset() {
    yaw = 0;
    pitch = -0.13;
    cam.position.set(0, 2.16, 4.65);
    cam.fov = 64;
    cam.updateProjectionMatrix();
  }
  reset();
  function toggle() {
    lit = !lit;
    for (const l of lights) l.visible = lit;
    ambient.intensity = lit ? 0.96 : 0.34;
    blue.intensity = lit ? 2 : 0.85;
    light.color.set(lit ? 0xffdf99 : 0x765943);
    for (const l of lamps) {
      l.userData.silk.emissiveIntensity = lit ? 1.6 : 0;
      l.userData.halo.visible = lit;
    }
    canvas.dispatchEvent(new CustomEvent("power", { detail: lit }));
  }
  let audio: AudioContext | undefined;
  function surprise() {
    reset();
    start = clock.value;
    if (!window.AudioContext) return;
    audio ??= new AudioContext();
    void audio.resume();
    const ctx = audio;
    for (const [i, hz] of [
      82.41, 123.47, 164.81, 246.94, 329.63, 493.88,
    ].entries()) {
      const tone = ctx.createOscillator(),
        gain = ctx.createGain(),
        at = ctx.currentTime + i * 0.39;
      tone.type = "sine";
      tone.frequency.setValueAtTime(hz * 0.96, at);
      tone.frequency.exponentialRampToValueAtTime(hz, at + 1.4);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.068 / (1 + i * 0.4), at + 0.75);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 7);
      tone.connect(gain).connect(ctx.destination);
      tone.start(at);
      tone.stop(at + 7.1);
    }
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = true;
    moved = 0;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const dx = e.clientX - lastX,
      dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    yaw -= dx * 0.004;
    pitch = T.MathUtils.clamp(pitch - dy * 0.004, -1.42, 1.42);
  };
  canvas.onpointerup = (e) => {
    drag = false;
    if (moved > 5) return;
    const r = new T.Raycaster();
    r.setFromCamera(
      new T.Vector2(
        (e.clientX / innerWidth) * 2 - 1,
        1 - (e.clientY / innerHeight) * 2,
      ),
      cam,
    );
    if (r.intersectObject(red).length) surprise();
    else if (r.intersectObjects(lamps).length) toggle();
  };
  canvas.onwheel = (e) => {
    cam.fov = T.MathUtils.clamp(cam.fov + e.deltaY * 0.025, 35, 80);
    cam.updateProjectionMatrix();
  };
  const down = (e: KeyboardEvent) => {
    if (!document.querySelector("dialog[open]")) keys.add(e.code);
  };
  const up = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.075, (now - last) / 1000);
    last = now;
    const t = (clock.value += dt);
    const key = (s: string) => Number(keys.has(s));
    yaw += (key("ArrowLeft") - key("ArrowRight")) * dt * 1.4;
    const x = key("KeyD") - key("KeyA"),
      z = key("KeyS") - key("KeyW") + key("ArrowDown") - key("ArrowUp");
    const p = cam.position.clone().add(
      new T.Vector3(x, 0, z)
        .normalize()
        .applyAxisAngle(new T.Vector3(0, 1, 0), yaw)
        .multiplyScalar(dt * 2.8),
    );
    const local = bed.worldToLocal(p.clone());
    const clear = Math.abs(local.x) > 2.12 || Math.abs(local.z) > 2.17;
    if (
      clear &&
      Math.hypot(p.x, p.z) < 5.95 &&
      Math.hypot(p.x - 3.12, p.z + 1.31) > 1.15 &&
      Math.hypot(p.x - 3.58, p.z - 2.47) > 1.15 &&
      Math.hypot(p.x - 2.39, p.z - 0.74) > 0.85 &&
      lamps.every(
        (l) => Math.hypot(l.position.x - p.x, l.position.z - p.z) > 0.64,
      )
    )
      cam.position.copy(p);
    cam.rotation.set(pitch, yaw, 0, "YXZ");
    snow.rotation.y = t * 0.009;
    snow.position.y = Math.sin(t * 0.2) * 0.52;
    school.position.x = 10 * Math.sin(t * 0.06);
    jellies.forEach((g, i) => {
      const { y, angle, size } = g.userData;
      g.position.y = y + 0.27 * Math.sin(t * 0.65 + i * 2);
      g.rotation.z = angle + 0.11 * Math.sin(t * 0.56 + i);
      const k = 0.056 * Math.sin(t * 1.74 + i);
      g.scale.set(size * (1 + k), size * (1 - k), size * (1 + k));
    });
    const u = (t - start) / 11;
    ray.visible = u < 1;
    magic.value = u < 1 ? Math.sin(pi * u) : 0;
    if (ray.visible) {
      ray.position.set((u - 0.5) * 32, 2.65 + Math.sin(u * 6.28), -8.4);
      ray.rotation.set(0.1, -pi / 2, -0.59);
    }
    renderer.render(scene, cam);
  });
  return {
    reset,
    toggle,
    surprise,
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      scene.traverse((o) => {
        if (
          o instanceof T.Mesh ||
          o instanceof T.Line ||
          o instanceof T.Points ||
          o instanceof T.Sprite
        ) {
          o.geometry.dispose();
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
      void audio?.close();
      renderer.dispose();
    },
  };
}
