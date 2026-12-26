import * as THREE from "three";
import { box, cyl, dotTexture, glow, group, painted, rng } from "./kit";

export const STREET = -24;
const MOON_DIR = new THREE.Vector3(-0.32, 0.34, -0.88).normalize();

/** Sky, moon, the snowbound harbour town, the river, the clock tower and falling snow. */
export function buildOutside(scene: THREE.Scene) {
  const g = group(scene);
  const time = { value: 0 };
  const party = { value: 0 };
  const r = rng(1931);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(420, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { time, moonDir: { value: MOON_DIR } },
      vertexShader: `varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `
        uniform float time; uniform vec3 moonDir; varying vec3 d;
        float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          float a=hash(vec3(i,0.)), b=hash(vec3(i+vec2(1,0),0.)), c=hash(vec3(i+vec2(0,1),0.)), e=hash(vec3(i+1.,0.));
          return mix(mix(a,b,f.x),mix(c,e,f.x),f.y); }
        void main(){
          vec3 n = normalize(d);
          float h = max(n.y,0.);
          vec3 col = mix(vec3(.11,.085,.16), vec3(.018,.035,.10), smoothstep(0.,.22,h));
          col = mix(col, vec3(.004,.008,.03), smoothstep(.22,.8,h));
          vec3 cell = floor(n*210.);
          float s = step(.9965, hash(cell));
          float tw = .65 + .35*sin(time*2. + hash(cell+3.)*30.);
          col += s * tw * smoothstep(.03,.2,h) * (.3 + hash(cell+7.));
          float m = max(dot(n,moonDir),0.);
          col += vec3(.45,.55,.8) * (pow(m,600.)*.5 + pow(m,24.)*.12);
          float a = atan(n.x,-n.z);
          float band = exp(-pow((n.y - .36 - .07*sin(a*3.+time*.05))*9.,2.));
          col += vec3(.02,.16,.12) * band * noise(vec2(a*16.+time*.08, n.y*5.)) * smoothstep(1.8,.2,abs(a+.3));
          gl_FragColor = vec4(col,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  g.add(sky);

  const moonTex = painted(512, 256, (c, w, h) => {
    c.fillStyle = "#f3ecd8";
    c.fillRect(0, 0, w, h);
    const m = rng(5);
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgba(120,118,110,${0.05 + m() * 0.3})`;
      c.beginPath();
      c.arc(m() * w, m() * h, m() ** 3 * 34 + 1, 0, 7);
      c.fill();
    }
  });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(11, 40, 30), new THREE.MeshBasicMaterial({ map: moonTex, color: new THREE.Color(1.06, 1.03, 0.94) }));
  moon.position.copy(MOON_DIR).multiplyScalar(340);
  g.add(moon);

  // ---------- buildings: one instanced box, windows drawn in the shader
  const cityUniforms = { time, party };
  const fog = `col = mix(col, vec3(.085,.07,.14), smoothstep(30.,260.,dist));`;
  const buildingMat = new THREE.ShaderMaterial({
    uniforms: cityUniforms,
    vertexShader: `
      attribute float seed; varying vec3 wp; varying vec3 nrm; varying float sd;
      void main(){
        vec4 p = modelMatrix * instanceMatrix * vec4(position,1.);
        wp = p.xyz; nrm = normal; sd = seed;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      uniform float time, party; varying vec3 wp; varying vec3 nrm; varying float sd;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      void main(){
        float dist = length(wp - cameraPosition);
        vec3 col = mix(vec3(.030,.033,.062), vec3(.075,.045,.055), step(.6,sd)) * (.55 + .45*abs(nrm.z));
        if(nrm.y > .5) col = vec3(.22,.27,.42);
        else {
          vec2 uv = vec2(abs(nrm.x)>.5 ? wp.z : wp.x, wp.y) / vec2(1.25,1.7);
          vec2 id = floor(uv), f = fract(uv);
          vec2 w = fwidth(uv);
          float win = smoothstep(.26-w.x,.26+w.x,f.x)*smoothstep(.74+w.x,.74-w.x,f.x)*smoothstep(.24-w.y,.24+w.y,f.y)*smoothstep(.78+w.y,.78-w.y,f.y);
          float h = hash(id + sd*91.);
          float lit = step(.66 - .12*party, h);
          float blink = step(.985, hash(id+7.)) * step(.5, fract(time*.25 + h*9.));
          vec3 lamp = mix(vec3(1.,.62,.24), vec3(1.,.86,.55), hash(id+3.));
          if(hash(id+sd*5.) > .93) lamp = vec3(.45,.65,1.);
          col = mix(col, lamp*(.55+.6*hash(id+11.)), win*lit*(1.-blink));
          col = mix(col, vec3(.015,.02,.04), win*(1.-lit));
          col += vec3(.20,.24,.36) * smoothstep(.92,.97,f.y) * .35;
          col += vec3(.12,.07,.03) * exp(-(wp.y+24.)*.35);
        }
        ${fog}
        gl_FragColor = vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
  type B = { x: number; z: number; w: number; h: number; d: number; roof: boolean };
  const buildings: B[] = [];
  for (let row = 0; row < 15; row++) {
    const z = -17 - row * 9 - (row > 2 ? 16 : 0); // gap for the river
    const spread = 45 + row * 13;
    for (let x = -spread; x < spread; ) {
      const w = 3.5 + r() * 5;
      const h = row < 3 ? 6 + r() * 11 : 8 + r() * 14 + (r() > 0.93 ? 14 : 0) - (row > 9 ? 2 : 0);
      if (!(Math.abs(x + w / 2 + 17) < 5 && row === 3)) buildings.push({ x: x + w / 2, z: z + (r() - 0.5) * 3, w, h, d: 4 + r() * 3, roof: h < 19 && r() > 0.35 });
      x += w + 0.4 + r() * 1.6;
    }
  }
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), buildingMat, buildings.length);
  const seeds = new Float32Array(buildings.length);
  const m = new THREE.Matrix4();
  buildings.forEach((b, i) => {
    m.makeScale(b.w, b.h, b.d).setPosition(b.x, STREET + b.h / 2, b.z);
    boxes.setMatrixAt(i, m);
    seeds[i] = r();
  });
  boxes.geometry.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 1));
  boxes.frustumCulled = false;
  g.add(boxes);

  const prism = new THREE.CylinderGeometry(0.001, 0.72, 1, 4, 1).rotateY(Math.PI / 4);
  const roofed = buildings.filter((b) => b.roof);
  const roofs = new THREE.InstancedMesh(prism, new THREE.MeshBasicMaterial({ color: 0x55658f }), roofed.length);
  roofed.forEach((b, i) => {
    const rise = 1 + r() * 2.2;
    m.makeScale(b.w * 1.02, rise, b.d * 1.02).setPosition(b.x, STREET + b.h + rise / 2, b.z);
    roofs.setMatrixAt(i, m);
    roofs.setColorAt(i, new THREE.Color().setScalar(0.6 + r() * 0.5));
  });
  roofs.frustumCulled = false;
  g.add(roofs);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 600), new THREE.MeshBasicMaterial({ color: 0x161b30 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, STREET - 0.05, -200);
  g.add(ground);

  // ---------- river with reflections
  const river = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 21),
    new THREE.ShaderMaterial({
      uniforms: cityUniforms,
      vertexShader: `varying vec3 wp; void main(){ vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `
        uniform float time, party; varying vec3 wp;
        float hash(float p){ return fract(sin(p*127.1)*43758.5453); }
        void main(){
          float dist = length(wp - cameraPosition);
          vec3 col = vec3(.012,.025,.055);
          float c = floor(wp.x/1.7);
          float x = fract(wp.x/1.7);
          float ripple = sin(wp.z*4. + time*2.2 + hash(c)*20. + sin(wp.x*3.+time)) *.5+.5;
          float streak = step(.55,hash(c)) * smoothstep(.5,.0,abs(x-.5)) * smoothstep(.55,1.,ripple);
          vec3 lamp = mix(vec3(1.,.6,.2), vec3(.4,.6,1.), step(.85,hash(c+4.)));
          col += lamp*streak*(.6+party*.8);
          col += vec3(.06,.09,.16)*smoothstep(.9,1.,sin(wp.z*7.+wp.x*.7+time));
          ${fog}
          gl_FragColor = vec4(col,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, STREET + 0.05, -51);
  g.add(river);

  // ---------- street lamps and bridge
  const dots = dotTexture();
  const lampPos: number[] = [];
  for (let x = -90; x <= 90; x += 4.5) lampPos.push(x, STREET + 1.6, -40.5, x, STREET + 1.6, -61.5, x + 2, STREET + 1.6, -12);
  for (let z = -41; z >= -61; z -= 3.3) lampPos.push(9.5, STREET + 3.4, z, 14.5, STREET + 3.4, z);
  const lampGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(lampPos, 3));
  g.add(new THREE.Points(lampGeo, new THREE.PointsMaterial({ map: dots, size: 1.2, color: new THREE.Color(2, 1.25, 0.55), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  box(g, 5, 0.8, 21, new THREE.MeshBasicMaterial({ color: 0x1a1d2e }), 12, STREET + 2, -51);

  // ---------- clock tower
  const tower = group(g, -17, STREET, -45);
  const stone = new THREE.MeshBasicMaterial({ color: 0x241c33 });
  box(tower, 6, 27, 6, stone, 0, 13.5, 0);
  box(tower, 7, 1, 7, new THREE.MeshBasicMaterial({ color: 0x6b769f }), 0, 27.4, 0);
  box(tower, 5.4, 5.6, 5.4, stone, 0, 30.6, 0);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(4.4, 8, 4), new THREE.MeshBasicMaterial({ color: 0x3b4a72 }));
  spire.rotation.y = Math.PI / 4;
  spire.position.y = 37.4;
  tower.add(spire);
  cyl(tower, 0.12, 0.12, 2.4, glow(0xffd27a, 2), 0, 42.4, 0, 8);
  const faceCanvas = painted(256, 256, () => {});
  const face = new THREE.Mesh(new THREE.CircleGeometry(2.1, 48), new THREE.MeshBasicMaterial({ map: faceCanvas, color: new THREE.Color(1.15, 1.1, 1) }));
  face.position.set(0, 30.6, 2.75);
  tower.add(face);
  const setTower = (seconds: number) => {
    drawClockFace((faceCanvas.image as HTMLCanvasElement).getContext("2d")!, 256, seconds);
    faceCanvas.needsUpdate = true;
  };

  // ---------- snow
  const flakes = 2600;
  const snowPos = new Float32Array(flakes * 3);
  for (let i = 0; i < flakes; i++) {
    const near = i < 900;
    snowPos.set([(r() - 0.5) * (near ? 16 : 60), r() * 20, near ? -4.25 - r() * 7 : -7 - r() * 30], i * 3);
  }
  const snow = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(snowPos, 3)),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time, map: { value: dots } },
      vertexShader: `
        uniform float time; varying float a;
        void main(){
          vec3 p = position;
          float s = fract(sin(dot(position.xz, vec2(12.9,78.2)))*43758.5);
          p.y = mod(position.y - time*(.35+s*.5), 20.) - 8.;
          p.x += sin(time*.6 + s*30.)*.25;
          p.z += cos(time*.5 + s*20.)*.12;
          p.z = min(p.z, -4.22);
          vec4 mv = modelViewMatrix*vec4(p,1.);
          gl_PointSize = (14.+s*20.)/ -mv.z + 1.;
          a = .45 + .4*s;
          gl_Position = projectionMatrix*mv;
        }`,
      fragmentShader: `uniform sampler2D map; varying float a;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(.75,.82,1., t.a*a); }`,
    }),
  );
  snow.frustumCulled = false;
  g.add(snow);

  setTower(-120);
  return { moonDir: MOON_DIR, time, party, setTower };
}

/** A clock face showing `seconds` relative to midnight (negative means before). */
export function drawClockFace(c: CanvasRenderingContext2D, size: number, seconds: number) {
  const s = size / 2;
  c.save();
  c.translate(s, s);
  c.fillStyle = "#f6e9c4";
  c.beginPath();
  c.arc(0, 0, s, 0, 7);
  c.fill();
  c.strokeStyle = "#3b2a10";
  c.lineWidth = s * 0.05;
  c.beginPath();
  c.arc(0, 0, s * 0.95, 0, 7);
  c.stroke();
  c.fillStyle = "#2b1d08";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `${s * 0.17}px 'Didot','Bodoni 72',Georgia,serif`;
  ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    c.fillText(n, Math.cos(a) * s * 0.76, Math.sin(a) * s * 0.76);
  });
  const t = (((seconds % 43200) + 43200) % 43200) / 60; // minutes past twelve
  const hand = (turn: number, len: number, width: number, color: string) => {
    const a = turn * Math.PI * 2 - Math.PI / 2;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(-Math.cos(a) * len * 0.15, -Math.sin(a) * len * 0.15);
    c.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    c.stroke();
  };
  hand(t / 720, s * 0.45, s * 0.07, "#2b1d08");
  hand((t % 60) / 60, s * 0.66, s * 0.045, "#2b1d08");
  hand((((seconds % 60) + 60) % 60) / 60, s * 0.72, s * 0.018, "#a01818");
  c.restore();
}
