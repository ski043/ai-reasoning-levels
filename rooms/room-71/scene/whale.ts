import * as THREE from "three";
import { softDot } from "./textures";

/** The Old Year: a whale made of night sky. Nose towards +X, about 18 m long. */
export function buildWhale() {
  const uniforms = { uTime: { value: 0 }, uFade: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    transparent: true,
    vertexShader: `uniform float uTime; varying vec3 vLocal; varying vec3 vN; varying vec3 vView;
      void main(){
        vec3 p = position; vLocal = p;
        float tail = clamp((5.0 - p.x)/14.0, 0.0, 1.2);
        p.y += sin(uTime*1.9 + p.x*0.32) * tail*tail * 1.5;
        vec4 mv = modelViewMatrix*vec4(p,1.0);
        vN = normalize(normalMatrix*normal); vView = -mv.xyz;
        gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; uniform float uFade; varying vec3 vLocal; varying vec3 vN; varying vec3 vView;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      void main(){
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 2.0);
        float belly = smoothstep(0.2, -1.0, vLocal.y) * smoothstep(-4.0, 1.0, vLocal.x);
        vec3 col = mix(vec3(0.03,0.07,0.2), vec3(0.22,0.36,0.6), belly);
        col *= 1.0 - 0.45*belly*step(0.55, fract(vLocal.z*3.2));
        vec3 cell = floor(vLocal*6.0); float h = hash(cell);
        float star = step(0.975, h) * smoothstep(0.5, 0.1, length(fract(vLocal*6.0)-0.5));
        col += vec3(0.8,0.95,1.0) * star * (0.8 + 0.8*sin(uTime*3.0 + h*200.0));
        col += vec3(0.25,0.75,1.0) * rim * 1.15;
        gl_FragColor = vec4(col, uFade); }`,
  });

  const group = new THREE.Group();

  // body: rings from tail (x=-9) to nose (x=9)
  const profile: [number, number, number][] = [
    // x, radius, centre height
    [-9, 0.16, 0.1], [-7.5, 0.34, 0.05], [-5.5, 0.75, 0], [-3, 1.45, 0], [0, 2.05, 0], [3, 2.15, -0.05],
    [5.5, 1.85, -0.15], [7.5, 1.3, -0.25], [8.7, 0.7, -0.3], [9.1, 0.02, -0.3],
  ];
  const curve = new THREE.CatmullRomCurve3(profile.map(([x, r, y]) => new THREE.Vector3(x, r, y)), false, "catmullrom", 0.3);
  const RINGS = 90;
  const SIDES = 48;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    const s = curve.getPoint(i / RINGS);
    for (let j = 0; j <= SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      const c = Math.cos(a);
      pos.push(s.x, s.z + Math.sin(a) * s.y * (Math.sin(a) < 0 ? 0.95 : 0.82), c * s.y);
      if (i < RINGS && j < SIDES) {
        const k = i * (SIDES + 1) + j;
        idx.push(k, k + 1, k + SIDES + 1, k + 1, k + SIDES + 2, k + SIDES + 1);
      }
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  body.setIndex(idx);
  body.computeVertexNormals();
  group.add(new THREE.Mesh(body, material));

  const fin = (points: [number, number][]) => {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 2)
      shape.quadraticCurveTo(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2, curveSegments: 16 });
    g.rotateX(Math.PI / 2); // shape y becomes z
    return g;
  };
  group.add(
    new THREE.Mesh(
      fin([[-8.6, 0], [-9.3, 2.2], [-11.6, 3.6], [-10.2, 1.4], [-10.3, 0], [-10.2, -1.4], [-11.6, -3.6], [-9.3, -2.2], [-8.6, 0]]),
      material,
    ),
  );
  for (const side of [1, -1]) {
    const g = fin([[3.8, 0], [2.6, 3], [-0.2, 4.6], [1.4, 2.4], [1.6, 0]]);
    g.scale(1, 1, side);
    const flipper = new THREE.Mesh(g, material);
    flipper.position.set(0, -1.05, side * 1.6);
    flipper.rotation.x = side * 0.35;
    group.add(flipper);
  }
  const dorsal = fin([[0, 0], [-0.8, 1.2], [-1.9, 1.3], [-1.3, 0.6], [-1.8, 0]]);
  dorsal.rotateX(-Math.PI / 2);
  const d = new THREE.Mesh(dorsal, material);
  d.position.set(-2.6, 1.15, 0);
  group.add(d);

  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff1c0 }));
    eye.position.set(6.4, -0.35, side * 1.6);
    group.add(eye);
  }

  // a wake of little lights
  const N = 700;
  const wake = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const back = Math.random();
    wake.set([6 - back * 28, (Math.random() - 0.5) * (3 + back * 6), (Math.random() - 0.5) * (4 + back * 7)], i * 3);
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute("position", new THREE.BufferAttribute(wake, 3));
  const dust = new THREE.Points(
    wg,
    new THREE.PointsMaterial({ map: softDot(), color: 0x9adfff, size: 0.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  group.add(dust);
  group.traverse((o) => (o.frustumCulled = false));

  return { group, uniforms, dust };
}
