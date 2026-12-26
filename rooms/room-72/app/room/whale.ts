import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const L = 19;
/** Local +x is her head. */
const HALF = L / 2;
export const EYE = new THREE.Vector3(HALF - 3.6, -0.15, 0);

function radius(u: number): [number, number, number] {
  // u: 0 at the tail stock, 1 at the snout. Returns half height, half width, centre height.
  const keys: [number, number, number, number][] = [
    [0, 0.22, 0.14, 0.15],
    [0.12, 0.5, 0.36, 0.08],
    [0.3, 1.25, 1.05, 0],
    [0.5, 2.05, 1.85, -0.1],
    [0.68, 2.25, 2.1, -0.25],
    [0.82, 1.9, 1.95, -0.3],
    [0.93, 1.25, 1.5, -0.3],
    [0.985, 0.65, 0.9, -0.3],
    [1, 0.02, 0.02, -0.3],
  ];
  let i = 1;
  while (keys[i][0] < u) i++;
  const a = keys[i - 1];
  const b = keys[i];
  let k = (u - a[0]) / (b[0] - a[0]);
  k = i === keys.length - 1 ? Math.sin((k * Math.PI) / 2) : k;
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
}

function body() {
  const rings = 110;
  const seg = 56;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const [ry, rz, cy] = radius(u);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const s = Math.sin(a);
      const flat = s > 0 && u > 0.75 ? 1 - 0.18 * Math.min(1, (u - 0.75) * 6) : 1; // flatter head
      pos.push(-HALF + u * L, cy + s * ry * flat, Math.cos(a) * rz);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      const b = a + seg + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A thin, rounded blade from a 2D outline (x, y). */
function blade(shape: THREE.Shape, thickness: number) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: true, bevelThickness: thickness, bevelSize: 0.08, bevelSegments: 2, curveSegments: 24 });
  g.translate(0, 0, -thickness / 2);
  g.deleteAttribute("uv");
  return g;
}

function fluke() {
  const s = new THREE.Shape();
  s.moveTo(0.8, 0);
  s.bezierCurveTo(-0.3, 0.6, -0.8, 2.6, -2.3, 3.9);
  s.bezierCurveTo(-2.3, 2.6, -1.5, 1.0, -1.3, 0);
  s.bezierCurveTo(-1.5, -1.0, -2.3, -2.6, -2.3, -3.9);
  s.bezierCurveTo(-0.8, -2.6, -0.3, -0.6, 0.8, 0);
  return blade(s, 0.12).rotateX(Math.PI / 2).translate(-HALF - 0.2, 0.15, 0);
}

function fin(side: 1 | -1) {
  const s = new THREE.Shape();
  s.moveTo(0.7, 0);
  s.bezierCurveTo(0.6, 2.2, -1.6, 4.4, -3.4, 5.4);
  s.bezierCurveTo(-3.0, 3.6, -1.6, 1.2, -0.8, 0);
  s.lineTo(0.7, 0);
  const g = blade(s, 0.1).rotateX((side * Math.PI) / 2);
  g.rotateX(side * 0.55); // droop
  g.translate(2.6, -1.3, side * 1.55);
  return g;
}

const swim = `
  uniform float time;
  vec3 swim(vec3 p){
    float w = smoothstep(4., -9.5, p.x);
    p.y += sin(p.x*.34 + time*2.1) * w*w * 1.05 + sin(time*2.1+2.5)*.12;
    p.y += step(2.9, abs(p.z)) * sin(time*1.3)*(abs(p.z)-2.9)*.22;
    return p;
  }`;

function skin(uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: `${swim}
      varying vec3 lp; varying vec3 n; varying vec3 wp;
      void main(){
        lp = position;
        vec3 p = swim(position);
        n = normalize(mat3(modelMatrix)*normal);
        vec4 w = modelMatrix*vec4(p,1.);
        wp = w.xyz;
        gl_Position = projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      uniform float time, fade; uniform vec3 moonDir; varying vec3 lp; varying vec3 n; varying vec3 wp;
      float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
      float noise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z); }
      void main(){
        vec3 N = normalize(n) * (gl_FrontFacing ? 1. : -1.);
        vec3 V = normalize(cameraPosition - wp);
        float mottled = noise(lp*1.3)*.6 + noise(lp*4.1)*.4;
        vec3 back = mix(vec3(.006,.018,.05), vec3(.022,.065,.14), mottled);
        float bellyLine = -1.0 + noise(lp*.7)*.5 + (lp.x-4.)*.04;
        float belly = smoothstep(bellyLine+.15, bellyLine-.25, lp.y) * step(-3., lp.x) * step(abs(lp.z), 2.6);
        float groove = smoothstep(.55,.95, abs(sin(atan(lp.z, -lp.y-.3)*26.)));
        vec3 base = mix(back, vec3(.13,.21,.34)*(1.-groove*.6), belly);
        float mouth = exp(-pow((lp.y + .75 - .09*(lp.x-6.) + .05*pow(max(lp.x-6.,0.),2.))*16.,2.)) * smoothstep(4.4,5.,lp.x);
        base *= 1. - mouth*.8;
        float diff = max(dot(N, moonDir),0.)*1.1 + max(N.y,0.)*.6 + .28;
        float warm = max(dot(N, normalize(vec3(0.,-.5,1.))),0.);
        vec3 col = base*diff + base*vec3(1.6,.8,.3)*warm*.55;
        float rim = pow(1.-max(dot(N,V),0.), 3.);
        col += vec3(.10,.55,.95)*rim*1.25;
        // Freckles of living light running along her flanks.
        vec3 cell = floor(lp*3.2), f = fract(lp*3.2)-.5;
        float dotm = smoothstep(.42,.08,length(f)) * step(.8,hash(cell));
        float line = exp(-pow((lp.y - .35 - .25*sin(lp.x*.5))*1.6,2.));
        float pulse = .5+.5*sin(time*2.6 - lp.x*.9 + hash(cell+2.)*2.);
        col += vec3(.3,1.,.92) * dotm * (line*1.6 + .08) * (.5+pulse*2.2);
        col += vec3(.25,.9,1.) * smoothstep(.055,.0,abs(lp.y + .25 - .3*sin(lp.x*.42+1.))) * step(abs(lp.x),7.5) * (.4+.9*pow(.5+.5*sin(lp.x*1.3+time*4.),6.));
        col += vec3(.4,.9,1.) * step(.93,hash(cell+9.)) * smoothstep(.3,.0,length(f)) * step(6.6,lp.x) * step(-.1,lp.y) * 1.4;
        gl_FragColor = vec4(col, fade);
        #include <colorspace_fragment>
      }`,
    transparent: true,
  });
}

function eye(uniforms: Record<string, THREE.IUniform>) {
  const parts = ([1, -1] as const).map((side) => {
    const u = (EYE.x + HALF) / L;
    const [, rz] = radius(u);
    // uv.x = side, so the shader can draw iris and lid on a disc.
    const g = new THREE.SphereGeometry(0.46, 32, 24);
    g.scale(1, 1, 0.42);
    const local = g.getAttribute("position").clone();
    g.setAttribute("local", local);
    g.translate(EYE.x, EYE.y, side * (rz - 0.1));
    return g;
  });
  const geo = mergeGeometries(parts);
  return new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      vertexShader: `${swim}
        attribute vec3 local; varying vec3 q;
        void main(){ q = local; gl_Position = projectionMatrix*modelViewMatrix*vec4(swim(position),1.); }`,
      fragmentShader: `
        uniform float fade, blink; uniform vec2 gaze; varying vec3 q;
        void main(){
          vec2 p = q.xy/.46;
          float d = length(p - gaze);
          float a = atan(p.y-gaze.y, p.x-gaze.x);
          vec3 col = vec3(.02,.04,.07);
          float iris = smoothstep(.66,.62,d);
          col = mix(col, mix(vec3(1.,.66,.22), vec3(.16,.34,.3), smoothstep(.2,.64,d)) * (.85+.2*sin(a*23.)), iris);
          col = mix(col, vec3(.005), smoothstep(.31,.27,d));
          col += vec3(1.4) * smoothstep(.1,.06,length(p-gaze-vec2(.18,.2)));
          col += vec3(.9) * smoothstep(.05,.02,length(p-gaze+vec2(.16,.14)));
          float open = 1. - blink;
          float lid = smoothstep(open*.82 - .03, open*.82 + .03, abs(p.y + p.x*p.x*.12));
          col = mix(col, vec3(.035,.08,.14), lid);
          col += vec3(.1,.4,.55)*exp(-pow((abs(p.y + p.x*p.x*.12)-open*.82)*14.,2.))*.5;
          gl_FragColor = vec4(col, fade);
          #include <colorspace_fragment>
        }`,
    }),
  );
}

export function buildWhale(scene: THREE.Scene, moonDir: THREE.Vector3) {
  const uniforms = {
    time: { value: 0 },
    fade: { value: 1 },
    moonDir: { value: moonDir },
    blink: { value: 0 },
    gaze: { value: new THREE.Vector2() },
  };
  const whale = new THREE.Group();
  const mat = skin(uniforms);
  for (const g of [body(), fluke(), fin(1), fin(-1)]) {
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    whale.add(m);
  }
  const eyes = eye(uniforms);
  eyes.frustumCulled = false;
  whale.add(eyes);

  // A calf, following half a beat behind.
  const calf = new THREE.Group();
  for (const child of whale.children) {
    const c = (child as THREE.Mesh).clone();
    calf.add(c);
  }
  calf.scale.setScalar(0.24);
  whale.visible = calf.visible = false;
  scene.add(whale, calf);

  // Her path: [seconds, x, y, z]. She lingers with one eye at the balcony doors.
  const keys: [number, number, number, number][] = [
    [0, 62, -22, -55],
    [4, 36, -6, -32],
    [7.5, 17, 1.2, -16],
    [10, 7.8, 1.9, -13],
    [15.5, 4.4, 2.2, -12.9],
    [18.5, -6, 3.2, -14.5],
    [22, -24, 8, -24],
    [27, -52, 26, -60],
  ];
  const pts = keys.map((k) => new THREE.Vector3(k[1], k[2], k[3]));
  const tangents = keys.map((k, i) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(keys.length - 1, i + 1);
    const t = pts[b].clone().sub(pts[a]).divideScalar(keys[b][0] - keys[a][0]);
    if (i === 3 || i === 4) t.multiplyScalar(0.3);
    return t;
  });
  const at = (t: number, out: THREE.Vector3) => {
    t = THREE.MathUtils.clamp(t, 0, keys[keys.length - 1][0]);
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1][0] <= t) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const s = (t - keys[i][0]) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    return out
      .copy(pts[i])
      .multiplyScalar(2 * s3 - 3 * s2 + 1)
      .addScaledVector(tangents[i], h * (s3 - 2 * s2 + s))
      .addScaledVector(pts[i + 1], -2 * s3 + 3 * s2)
      .addScaledVector(tangents[i + 1], h * (s3 - s2));
  };

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const pose = (obj: THREE.Object3D, t: number, offset: THREE.Vector3) => {
    at(t, a);
    at(t + 0.6, b).sub(at(t - 0.6, new THREE.Vector3()));
    // At the doors she levels out and turns broadside.
    const still = THREE.MathUtils.smoothstep(t, 7.5, 10) * (1 - THREE.MathUtils.smoothstep(t, 15.5, 18.5));
    const yaw = THREE.MathUtils.lerp(Math.atan2(-b.z, b.x), Math.sign(Math.atan2(-b.z, b.x)) * Math.PI * 0.985, still);
    const pitch = THREE.MathUtils.clamp(Math.atan2(b.y, Math.hypot(b.x, b.z)), -0.6, 0.6) * (1 - still);
    obj.position.copy(a).add(offset);
    obj.rotation.set(0, yaw, pitch, "YXZ");
  };

  const zero = new THREE.Vector3();
  const calfOffset = new THREE.Vector3(3.5, -1.6, 2.8);
  return {
    /** Position of the blowhole in the world, for the spout. */
    blowhole: () => whale.localToWorld(new THREE.Vector3(HALF - 4.6, 2, 0)),
    /** `t` in seconds from her first appearance, or null to hide her. */
    update(t: number | null, clock: number, viewer: THREE.Vector3) {
      whale.visible = calf.visible = t !== null && t >= 0 && t < 27;
      if (t === null || !whale.visible) return;
      uniforms.time.value = clock;
      uniforms.fade.value = Math.min(1, t / 3, (27 - t) / 3);
      const blinkAt = (x: number) => Math.max(0, 1 - Math.abs(t - x) / 0.28);
      uniforms.blink.value = Math.max(blinkAt(11.6), blinkAt(14.6), blinkAt(14.95));
      pose(whale, t, zero);
      pose(calf, t - 1.4, calfOffset);
      whale.updateMatrixWorld();
      // The eye follows whoever is looking.
      const eyeWorld = whale.localToWorld(EYE.clone());
      const d = viewer.clone().sub(eyeWorld).normalize();
      const flip = Math.cos(whale.rotation.y) < 0 ? -1 : 1;
      uniforms.gaze.value.set(THREE.MathUtils.clamp(d.x * flip * 0.5, -0.22, 0.22), THREE.MathUtils.clamp(d.y * 0.5, -0.18, 0.18));
    },
  };
}
