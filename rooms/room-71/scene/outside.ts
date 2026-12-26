import * as THREE from "three";
import { canvasTexture, clockFace, rnd } from "./textures";

const skyVert = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const skyFrag = `
uniform float uTime; uniform float uAurora; uniform float uFlash; uniform vec3 uFlashColor;
varying vec3 vDir;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
void main(){
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(vec3(0.16,0.10,0.20), vec3(0.008,0.016,0.052), pow(h, 0.45));
  vec3 cell = floor(d*230.0);
  float s = step(0.9965, hash(cell));
  col += s * (0.5+0.5*sin(uTime*2.0+hash(cell+1.0)*40.0)) * smoothstep(0.02,0.25,d.y) * 0.9;
  float m = dot(d, normalize(vec3(-0.35,0.42,-0.85)));
  col += vec3(1.0,0.95,0.8) * smoothstep(0.99935,0.99955,m) + vec3(0.25,0.3,0.45)*pow(max(m,0.0),260.0);
  float a = atan(d.x, d.z);
  float wave = sin(a*3.0 + uTime*0.25) * 0.09 + sin(a*7.0 - uTime*0.4)*0.04;
  float band = exp(-pow((d.y - 0.42 - wave)*7.0, 2.0)) + 0.7*exp(-pow((d.y - 0.68 + wave)*9.0, 2.0));
  float rays = 0.6 + 0.4*sin(a*46.0 + sin(a*9.0+uTime)*3.0);
  col += mix(vec3(0.05,0.85,0.55), vec3(0.45,0.2,0.9), smoothstep(0.35,0.75,d.y)) * band * rays * (0.04 + uAurora*0.45);
  col += uFlashColor * uFlash * pow(1.0-h, 3.0) * 0.07;
  gl_FragColor = vec4(col, 1.0);
}`;

const cityVert = `
varying vec3 vPos; varying vec3 vNormal2;
void main(){
  vec4 p = modelMatrix * instanceMatrix * vec4(position,1.0);
  vPos = p.xyz; vNormal2 = normal;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;
const cityFrag = `
uniform float uTime; uniform float uFlash; uniform vec3 uFlashColor;
varying vec3 vPos; varying vec3 vNormal2;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec3 col = vec3(0.022,0.028,0.055);
  if (vNormal2.y > 0.5) col = vec3(0.14,0.17,0.27);
  else {
    float u = abs(vNormal2.x) > 0.5 ? vPos.z : vPos.x;
    vec2 g = vec2(u/1.5, vPos.y/2.0);
    vec2 id = floor(g); vec2 f = fract(g);
    float lit = step(0.66, hash(id + floor(vNormal2.xz*3.0)));
    float win = step(0.22,f.x)*step(f.x,0.78)*step(0.25,f.y)*step(f.y,0.75);
    vec3 warm = mix(vec3(1.0,0.66,0.28), vec3(0.6,0.78,1.0), step(0.85, hash(id*1.7)));
    float far = smoothstep(60.0,160.0,length(vPos.xz));
    col += warm * lit * mix(win, 0.25, far) * (0.55 + 0.45*hash(id*3.1));
  }
  col += uFlashColor * uFlash * 0.035;
  float fog = smoothstep(50.0, 330.0, length(vPos.xz));
  col = mix(col, vec3(0.11,0.08,0.16), fog*0.85);
  gl_FragColor = vec4(col,1.0);
}`;

export function buildOutside() {
  const group = new THREE.Group();
  const uniforms = {
    uTime: { value: 0 },
    uAurora: { value: 0 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color() },
  };

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 48, 32),
    new THREE.ShaderMaterial({ uniforms, vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false }),
  );
  sky.renderOrder = -10;
  group.add(sky);

  const GROUND = -42;
  const count = 900;
  const unit = new THREE.BoxGeometry(1, 1, 1);
  unit.translate(0, 0.5, 0);
  const city = new THREE.InstancedMesh(
    unit,
    new THREE.ShaderMaterial({ uniforms, vertexShader: cityVert, fragmentShader: cityFrag }),
    count,
  );
  const m = new THREE.Matrix4();
  let placed = 0;
  while (placed < count) {
    const a = rnd() * Math.PI * 2;
    const r = 34 + Math.pow(rnd(), 0.8) * 250;
    const x = Math.sin(a) * r;
    const z = -Math.cos(a) * r;
    if (Math.abs(x) < 18 && z < -25 && z > -130) continue; // the avenue to the clock tower
    const w = 5 + rnd() * 8;
    let h = 12 + rnd() * rnd() * 46;
    if (r < 70) h = 10 + rnd() * 24;
    m.makeScale(w, h, 5 + rnd() * 8).setPosition(x, GROUND, z);
    city.setMatrixAt(placed++, m);
  }
  city.frustumCulled = false;
  group.add(city);

  const street = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshBasicMaterial({ color: 0x131726 }),
  );
  street.rotation.x = -Math.PI / 2;
  street.position.y = GROUND;
  group.add(street);

  // street lamps down the avenue
  const lampGeo = new THREE.BufferGeometry();
  const lamps: number[] = [];
  for (let z = -20; z > -130; z -= 5) lamps.push(-9, GROUND + 3, z, 9, GROUND + 3, z);
  for (let i = 0; i < 500; i++) lamps.push((rnd() - 0.5) * 360, GROUND + 1.5, (rnd() - 0.5) * 360);
  lampGeo.setAttribute("position", new THREE.Float32BufferAttribute(lamps, 3));
  group.add(new THREE.Points(lampGeo, new THREE.PointsMaterial({ color: 0xffc56b, size: 1.3, fog: false })));

  // clock tower
  const tower = new THREE.Group();
  tower.position.set(6, GROUND, -105);
  const stone = new THREE.MeshBasicMaterial({ color: 0x3a3550 });
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(11, 52, 11), stone);
  shaft.position.y = 26;
  const head = new THREE.Mesh(new THREE.BoxGeometry(13, 13, 13), new THREE.MeshBasicMaterial({ color: 0x4b4262 }));
  head.position.y = 58;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(10, 17, 4), new THREE.MeshBasicMaterial({ color: 0x1d4a47 }));
  roof.position.y = 73;
  roof.rotation.y = Math.PI / 4;
  const faceTex = canvasTexture(256, 256, (g) => clockFace(g, 256, -90));
  const face = new THREE.Mesh(new THREE.CircleGeometry(5, 40), new THREE.MeshBasicMaterial({ map: faceTex }));
  face.position.set(0, 58, 6.6);
  tower.add(shaft, head, roof, face);
  group.add(tower);

  // falling snow, only outside the walls
  const flakes = 2600;
  const pos = new Float32Array(flakes * 3);
  for (let i = 0; i < flakes; i++) {
    const north = i < flakes * 0.65;
    pos[i * 3] = north ? (rnd() - 0.5) * 30 : 5.6 + rnd() * 16;
    pos[i * 3 + 1] = rnd() * 16;
    pos[i * 3 + 2] = north ? -4.45 - Math.pow(rnd(), 1.5) * 20 : (rnd() - 0.5) * 18;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const snow = new THREE.Points(
    snowGeo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `uniform float uTime; varying float vA;
        void main(){ vec3 p = position;
          p.y = mod(p.y - uTime*(0.55+fract(position.x*7.3)*0.5), 16.0) - 6.0;
          p.x += sin(uTime*0.7 + position.z*3.0)*0.12;
          vec4 mv = modelViewMatrix*vec4(p,1.0);
          gl_PointSize = min(9.0, 26.0 / -mv.z);
          vA = 0.8;
          gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor = vec4(0.85,0.9,1.0, vA*(1.0-d*2.0)); }`,
    }),
  );
  snow.frustumCulled = false;
  group.add(snow);

  let lastClock = NaN;
  return {
    group,
    uniforms,
    setClock(seconds: number) {
      const s = Math.floor(seconds);
      if (s === lastClock) return;
      lastClock = s;
      clockFace((faceTex.image as HTMLCanvasElement).getContext("2d")!, 256, s);
      faceTex.needsUpdate = true;
    },
  };
}
