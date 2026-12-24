import * as THREE from "three";
import type { RoomAudio } from "./audio";
import { NOISE, SEA, U, lerp, mulberry, seaMaterial, smooth } from "./shared";

const rnd = mulberry(77);
const APOTHEM = 5.09;
/** Distance from the centre of the room to the outside of the glass, at an angle. */
function glassR(a: number) {
  const s = Math.PI / 6, d = a - Math.round(a / s) * s;
  return APOTHEM / Math.cos(d);
}

const SKIN_COMMON = `uniform float uFlush,uSkinGlow,uNear;
vec2 lamps(vec3 p){ vec3 c=floor(p),f=fract(p); float best=9.,id=0.; for(int i=0;i<27;i++){ vec3 o=vec3(float(i%3)-1.,float((i/3)%3)-1.,float(i/9)-1.); vec3 g=c+o; float h=fract(sin(dot(g,vec3(127.1,311.7,74.7)))*43758.5453); if(h<.5) continue; vec3 j=fract(h*vec3(51.3,97.1,33.7)); float d=length(o+j*.8+.1-f)/(.5+h*.8); if(d<best){best=d;id=h;} } return vec2(best,id); }`;
/** `scale` sizes the pattern; `head` adds the folds that ring the eye. */
const skin = (scale: number, head: boolean) => `
  vec3 q=vO*${scale.toFixed(2)}; float cells=fbm3(q*4.5+sin(uTime*.4)*.1); float big=fbm3(q*.55+vec3(0.,uTime*.04,0.));
  alb=mix(vec3(.13,.030,.028),vec3(.40,.13,.085),smoothstep(.25,.75,big)); alb=mix(alb,vec3(.58,.33,.22),smoothstep(.52,.72,cells)*.6); alb*=.45+.9*fbm3(q*9.);
  float wave=sin(uTime*2.2-length(vP.xz)*1.2+big*7.); alb=mix(alb,vec3(.55,.09,.04),uFlush*(.5+.5*wave)*.5);
  float e=.03; float b0=fbm3(q*3.2),bx=fbm3((q+vec3(e,0.,0.))*3.2),by=fbm3((q+vec3(0.,e,0.))*3.2),bz=fbm3((q+vec3(0.,0.,e))*3.2); N=normalize(N-vec3(bx-b0,by-b0,bz-b0)*9.); spec=.9;
  ${head ? `float dd=atan(length(vO.xy),vO.z),an=atan(vO.y,vO.x); float cre=.5+.5*sin(dd*62.+sin(an*3.)*1.6+fbm3(q*1.4)*5.); float ringz=exp(-pow((dd-.36)*5.5,2.)); alb*=1.-.62*ringz*cre*cre; alb*=mix(1.,smoothstep(.19,.30,dd),.8);` : ""}
  vec2 lp=lamps(q*${head ? "1.35" : "1.9"}); float dotc=smoothstep(.17,.10,lp.x),halo=exp(-lp.x*lp.x*16.); float tw=.35+.65*pow(.5+.5*sin(uTime*1.6+lp.y*50.-length(vO)*.9),2.);
  glow=(vec3(.35,1.2,1.5)*dotc+vec3(.02,.22,.32)*halo)*tw*uSkinGlow;
  vec3 Lr=normalize(vec3(0.,2.1,0.)-vP); float rr=length(vP.xz); float df=max(dot(N,Lr),0.); glow+=alb*vec3(1.,.66,.38)*(.05+1.25*df*df)*uNear*exp(-max(0.,rr-5.2)*.16);
  vec3 Vv=normalize(cameraPosition-vP); glow+=vec3(1.,.75,.5)*uNear*.35*pow(max(dot(N,normalize(Lr+Vv)),0.),36.)*(.4+cells);
  glow+=vec3(.02,.12,.15)*pow(1.-max(dot(N,Vv),0.),4.)*.6;`;

class Arm {
  static SEG = 120; static RAD = 16; static SUCK = 40;
  mesh: THREE.Mesh; pts: THREE.Vector3[] = []; radius: number[] = [];
  private pos: Float32Array; private nor: Float32Array;
  private shown: THREE.Vector3[]; private hiddenPts: THREE.Vector3[];
  constructor(public a: number, public top: number, public curl: number, public thick: number, mat: THREE.Material, public phase: number) {
    const n = Arm.SEG + 1, m = Arm.RAD, idx: number[] = [];
    this.pos = new Float32Array(n * m * 3); this.nor = new Float32Array(n * m * 3);
    for (let i = 0; i < Arm.SEG; i++) for (let j = 0; j < m; j++) { const p = i * m + j, q = i * m + ((j + 1) % m); idx.push(p, q, p + m, q, q + m, p + m); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
    for (let i = 0; i < n; i++) { this.pts.push(new THREE.Vector3()); this.radius.push(thick * Math.pow(1 - Arm.u(i), 0.8) + 0.016); }
    this.shown = []; this.hiddenPts = [];
  }
  /** Rings sit closer together toward the tip, where the arm curls tightest. */
  static u = (i: number) => 1 - (1 - i / Arm.SEG) ** 1.7;
  /** Lays the arm over the railing and up the window that faces `facing`. */
  aim(facing: number) {
    const P: THREE.Vector3[] = [], cyl = (da: number, r: number, y: number) => P.push(new THREE.Vector3(Math.cos(facing + da) * r, y, Math.sin(facing + da) * r));
    const s = Math.sign(this.a), a = this.a;
    cyl(a * 1.5, 11, -6); cyl(a * 1.35, 9.2, -2.4); cyl(a * 1.2, 7.7, 0.6); cyl(a * 1.1, 6.75, 1.42);
    const glass = (da: number, y: number, u: number) => cyl(da, glassR(facing + da) + this.thick * Math.pow(1 - u, 0.8) * 0.9 + 0.02, y);
    glass(a * 1.02, 0.95 + (this.top - 0.95) * 0.3, 0.55); glass(a * 0.95, 0.95 + (this.top - 0.95) * 0.72, 0.68);
    for (let k = 0; k <= 9; k++) { const q = k / 9, th = q * 5.4, R = 0.34 * this.curl * (1 - q * 0.78); glass(a * 0.9 - s * (Math.sin(th) * R) / 5.1, this.top + 0.05 + (1 - Math.cos(th)) * R * 0.8 - q * 0.05, 0.76 + q * 0.24); }
    const curve = new THREE.CatmullRomCurve3(P, false, "centripetal"); curve.arcLengthDivisions = 900;
    this.shown = Array.from({ length: Arm.SEG + 1 }, (_, i) => curve.getPointAt(Arm.u(i)));
    for (let k = 0; k < 14; k++) for (let i = 1; i < Arm.SEG * 0.55; i++) this.shown[i].lerp(this.shown[i - 1].clone().add(this.shown[i + 1]).multiplyScalar(0.5), 0.6); // no sharp elbows at the railing
    this.hiddenPts = this.shown.map((p, i) => { const l = Math.hypot(p.x, p.z), k = 9.5 + 3 * Math.sin(Arm.u(i) * 12); return new THREE.Vector3((p.x / l) * k, -9 + Arm.u(i) * 1.8, (p.z / l) * k); });
  }
  update(t: number, reach: number, tap: number) {
    if (!this.shown.length) return;
    const n = Arm.SEG + 1, T = new THREE.Vector3(), S = new THREE.Vector3(), B = new THREE.Vector3(), inward = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const u = Arm.u(i), k = smooth(0, 1, reach * 1.9 - (1 - u) * 0.0 - u * 0.9), p = this.pts[i].lerpVectors(this.hiddenPts[i], this.shown[i], k);
      const free = 1 - smooth(0.42, 0.6, u) * k, w = Math.sin(t * 0.9 + this.phase - u * 6) * (0.06 + 0.5 * free * (1 - k * 0.75)), l = Math.hypot(p.x, p.z);
      const off = (1 - k) * 1.2 * Math.sin(u * 3.1) + free * 0.05 * Math.sin(t * 1.1 + u * 9) + tap * smooth(0.6, 0.95, u) * 0.5;
      const cx = p.x / l, cz = p.z / l;
      p.x += cx * off - cz * w * 0.5; p.z += cz * off + cx * w * 0.5; p.y += Math.cos(t * 0.7 + this.phase + u * 5) * 0.05 * k + tap * u * 0.05;
      const min = glassR(Math.atan2(p.z, p.x)) + this.radius[i] * 0.95, r = Math.hypot(p.x, p.z);
      if (r < min) { p.x *= min / r; p.z *= min / r; }
    }
    for (let i = 0; i < n; i++) {
      const p = this.pts[i]; T.subVectors(this.pts[Math.min(n - 1, i + 1)], this.pts[Math.max(0, i - 1)]).normalize();
      inward.set(-p.x, 0, -p.z).normalize(); B.copy(inward).addScaledVector(T, -inward.dot(T)).normalize(); S.crossVectors(T, B);
      for (let j = 0; j < Arm.RAD; j++) {
        const a = (j / Arm.RAD) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), o = (i * Arm.RAD + j) * 3, r = this.radius[i], f = c > 0 ? 0.86 : 1;
        const nx = B.x * c + S.x * s, ny = B.y * c + S.y * s, nz = B.z * c + S.z * s;
        this.pos[o] = p.x + nx * r * f; this.pos[o + 1] = p.y + ny * r * f; this.pos[o + 2] = p.z + nz * r * f; this.nor[o] = nx; this.nor[o + 1] = ny; this.nor[o + 2] = nz;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
}

/** The thing that looks after the lamp. Sound the horn and it comes to see who called. */
export class Keeper {
  group = new THREE.Group();
  active = false;
  t = 0;
  /** What the rest of the room should do right now. */
  mood = { lamp: 1, small: 1, bio: 1, shake: 0, flee: 0, push: 0, swell: 0 };
  eyeWorld = new THREE.Vector3();
  watching = 0;
  private body = new THREE.Group(); private eye: THREE.Mesh; private lids: THREE.Mesh[] = []; private arms: Arm[] = [];
  private suckers: THREE.InstancedMesh; private marks: THREE.InstancedMesh; private markLife = { value: 0 };
  private u = { uFlush: { value: 0 }, uSkinGlow: { value: 0 }, uNear: { value: 0 } };
  private e = { uGaze: { value: new THREE.Vector3(0, 0, 1) }, uPupil: { value: 0.4 }, uNear: this.u.uNear };
  private facing = 0; private done = new Set<string>(); private gaze = new THREE.Vector3(0, 0, 1);

  constructor(private audio: RoomAudio) {
    const hide = (s: number, h: boolean, side: THREE.Side = THREE.FrontSide) => seaMaterial({ uniforms: this.u, common: SKIN_COMMON, fragment: skin(s, h), side }), armSkin = hide(1.6, false);
    const head = new THREE.SphereGeometry(1, 150, 110), p = head.attributes.position, v = new THREE.Vector3();
    const wob = (x: number, y: number, z: number) => Math.sin(x * 3.1 + y * 1.7) * Math.sin(y * 2.7 - z * 2.2) * Math.sin(z * 3.4 + x);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const d = Math.acos(Math.min(1, v.z)), a = Math.atan2(v.y, v.x);
      const fold = 0.22 * Math.exp(-(((d - 0.40) / 0.10) ** 2)) + 0.16 * Math.exp(-(((d - 0.60) / 0.06) ** 2)) * (0.6 + 0.4 * Math.sin(a * 2 + 1)) + 0.05 * Math.sin(a * 26) * Math.exp(-(((d - 0.36) / 0.14) ** 2));
      const r = 1 + 0.045 * wob(v.x, v.y, v.z) + 0.02 * wob(v.x * 3, v.y * 3, v.z * 3);
      const bulge = 0.75 * Math.exp(-((d / 0.33) ** 2)) - 2.4 * (1 - smooth(0.15, 0.235, d)) + fold;
      p.setXYZ(i, v.x * 8.2 * r, v.y * 9.6 * r, v.z * 8 * r + bulge);
    }
    head.computeVertexNormals(); this.body.add(new THREE.Mesh(head, hide(0.8, true)));
    const R = 1.62;
    this.eye = new THREE.Mesh(new THREE.SphereGeometry(R, 72, 48), new THREE.ShaderMaterial({ uniforms: { ...U, ...this.e },
      vertexShader: `varying vec3 vO,vP,vN; void main(){ vO=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${NOISE} ${SEA} uniform vec3 uGaze; uniform float uPupil,uNear; varying vec3 vO,vP,vN;
        void main(){ vec3 g=normalize(uGaze); vec3 ux=normalize(cross(vec3(0,1,0),g)),uy=cross(g,ux); vec2 q=vec2(dot(vO,ux),dot(vO,uy)); float d=acos(clamp(dot(vO,g),-1.,1.)); float a=atan(q.y,q.x);
        vec3 V=normalize(cameraPosition-vP),N=normalize(vN);
        // refraction makes the iris look deep
        vec3 Vl=V; float iris=.74;
        float fib=vn(vec2(a*26.,d*5.))*.6+vn(vec2(a*70.,d*9.))*.4; float ring=smoothstep(.28,.62,d);
        vec3 c=mix(vec3(1.15,.62,.12),vec3(.55,.16,.03),ring); c*=.45+.95*fib; c+=vec3(.9,.75,.2)*exp(-pow((d-.40-fib*.05)*13.,2.))*.7; c=mix(c,vec3(.05,.22,.20),smoothstep(.55,.72,d)*.6);
        vec2 pq=vec2(q.x*.72,q.y*1.28); float pr=length(pq)+.018*sin(a*3.+1.); float pw=.12+uPupil*.30; float pup=1.-smoothstep(pw-.018,pw+.018,pr); c+=vec3(1.,.55,.1)*exp(-pow((pr-pw-.03)*26.,2.))*.6;
        c=mix(c,vec3(.0015,.003,.004),pup); c+=vec3(.0,.06,.07)*pup*exp(-pr*pr*30.);
        vec3 scl=mix(vec3(.10,.085,.075),vec3(.34,.27,.21),vn3(vO*4.)); float vein=smoothstep(.055,.0,abs(fbm(vec2(a*3.,d*4.))-.5)); scl=mix(scl,vec3(.30,.03,.02),vein*.8);
        c=mix(c,vec3(.01),exp(-pow((d-iris)*22.,2.))); c=mix(c,scl,smoothstep(iris-.01,iris+.04,d));
        float shade=.35+.65*smoothstep(-.2,.75,dot(N,normalize(vec3(0.,2.,0.)-vP)));
        vec3 col=c*shade*(vec3(1.,.8,.6)*uNear*.95+beamLight(vP)*.5+vec3(.01,.03,.04));
        // wet reflection of the twelve bright windows and the lamp behind them
        vec3 Rf=reflect(-V,N); vec3 tr=vec3(0.,1.7,0.)-vP; vec3 hit=vP+Rf*dot(tr,Rf); vec3 dl=hit-vec3(0.,1.7,0.); float hh=dl.y; vec3 sd=normalize(cross(vec3(0,1,0),tr)); float hx=dot(dl,sd);
        float win=smoothstep(2.75,2.5,abs(hx))*smoothstep(1.35,1.2,abs(hh+.1))*smoothstep(.05,.11,abs(mod(hx+.65,1.3)-.65)); win*=step(0.,dot(tr,Rf));
        col+=vec3(1.,.62,.32)*win*uNear*.16*(.6+.4*vn(vec2(hx*2.,hh*2.)));
        float hl=exp(-dot(dl-vec3(0.,1.9,0.),dl-vec3(0.,1.9,0.))*.8)*step(0.,dot(tr,Rf)); col+=vec3(1.,.75,.45)*hl*(uLamp*2.+uNear*.5);
        col+=vec3(.05,.25,.3)*pow(1.-max(dot(N,V),0.),3.)*.35;
        gl_FragColor=vec4(throughWater(col,vP),1.); }` }));
    this.eye.position.z = 7.15; this.body.add(this.eye);
    for (const up of [true, false]) {
      const g = new THREE.SphereGeometry(R * 1.06, 64, 24, 0, 6.2832, up ? 0 : Math.PI / 2, Math.PI / 2), q = g.attributes.position;
      for (let i = 0; i < q.count; i++) { const y = Math.abs(q.getY(i)), k = 1 + 0.045 * Math.exp(-((y / 0.16) ** 2)) + 0.012 * Math.sin(y * 22); q.setXYZ(i, q.getX(i) * k, q.getY(i), q.getZ(i) * k); }
      g.computeVertexNormals();
      const lid = new THREE.Mesh(g, hide(1.5, false, THREE.DoubleSide)); lid.position.copy(this.eye.position); this.lids.push(lid); this.body.add(lid);
    }
    this.group.add(this.body);
    for (const [a, top, curl, th] of [[-0.235, 2.05, 0.8, 0.30], [0.24, 1.72, 0.95, 0.32], [-0.48, 1.75, 1.2, 0.34], [0.52, 2.3, 1.2, 0.35], [0.80, 1.5, 1.2, 0.32], [-0.82, 2.4, 1.3, 0.33]]) {
      const arm = new Arm(a, top, curl, th, armSkin, rnd() * 6); this.arms.push(arm); this.group.add(arm.mesh);
    }
    const cup = new THREE.LatheGeometry([[0.02, 0.05], [0.45, 0.02], [0.62, 0.22], [0.82, 0.42], [1.0, 0.34], [1.02, 0.1], [0.8, -0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 18).rotateX(Math.PI / 2);
    const count = this.arms.length * Arm.SUCK * 2;
    this.suckers = new THREE.InstancedMesh(cup, seaMaterial({ uniforms: this.u, common: "uniform float uFlush,uSkinGlow,uNear;", side: THREE.DoubleSide,
      fragment: `float rr=length(vO.xy); alb=mix(vec3(.75,.50,.42),vec3(.30,.07,.06),smoothstep(.55,.2,rr)); alb*=.75+.35*vn(vO.xy*6.+vI*30.); spec=.6; vec3 Lr=normalize(vec3(0.,1.7,0.)-vP); glow=alb*vec3(1.,.62,.32)*(.25+.75*max(dot(N,Lr),0.))*uNear*.8;` }), count);
    this.suckers.frustumCulled = false; this.group.add(this.suckers);
    this.marks = new THREE.InstancedMesh(new THREE.RingGeometry(0.45, 1.0, 26, 3), new THREE.ShaderMaterial({ uniforms: { ...U, uLife: this.markLife }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vO; varying float vI; void main(){ vO=position; vI=fract(instanceMatrix[3].y*9.7+instanceMatrix[3].x*5.3); gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
      fragmentShader: `${NOISE} uniform float uLife,uBio; varying vec3 vO; varying float vI; void main(){ float r=length(vO.xy); float a=smoothstep(.45,.6,r)*smoothstep(1.,.85,r)*(.4+.8*vn(vO.xy*7.+vI*50.)); a*=smoothstep(vI*.6,vI*.6+.4,uLife); gl_FragColor=vec4(vec3(.10,.42,.46)*a*(.30+.5*uBio),1.); }` }), count);
    this.marks.frustumCulled = false; this.marks.visible = false;
    this.group.visible = false;
  }
  get glassMarks() { return this.marks; }

  summon() { if (this.active) return false; this.active = true; this.t = 0; this.done.clear(); return true; }

  private once(name: string, at: number, fn: () => void) { if (this.t >= at && !this.done.has(name)) { this.done.add(name); fn(); } }

  private chooseWindow(camera: THREE.Camera) {
    const d = camera.getWorldDirection(new THREE.Vector3()), a = Math.atan2(d.z * 5 + camera.position.z * 0.6, d.x * 5 + camera.position.x * 0.6), s = Math.PI / 6;
    let best = 0, score = 9;
    for (let i = 0; i < 12; i++) { const q = -i * s; if (i >= 2 && i <= 4) continue; const e = Math.abs(Math.atan2(Math.sin(q - a), Math.cos(q - a))); if (e < score) { score = e; best = q; } }
    this.facing = best; this.arms.forEach((arm) => arm.aim(best));
    this.body.rotation.y = Math.atan2(-Math.cos(best), -Math.sin(best));
  }

  update(dt: number, time: number, camera: THREE.Camera) {
    const m = this.mood;
    if (this.markLife.value > 0) { this.markLife.value = Math.max(0, this.markLife.value - dt / 50); this.marks.visible = this.markLife.value > 0; }
    if (!this.active) { m.lamp = m.small = m.bio = 1; m.shake = m.push = m.swell = 0; m.flee = Math.max(0, m.flee - dt * 0.12); this.watching = 0; return; }
    const t = (this.t += dt);
    this.once("horn", 0.15, () => this.audio.horn());
    this.once("window", 3.6, () => { this.chooseWindow(camera); this.group.visible = true; });
    this.once("answer", 5.2, () => this.audio.answer());
    this.once("slither", 8.0, () => this.audio.slither(3.5));
    this.once("open", 12.3, () => this.audio.eye());
    this.once("t1", 16.0, () => this.audio.knock()); this.once("t2", 16.7, () => this.audio.knock()); this.once("t3", 17.4, () => this.audio.knock());
    this.once("hum", 19.0, () => this.audio.hum());
    this.once("leave", 24.6, () => { this.audio.slither(2.5); this.leaveMarks(); });
    this.once("relight", 27.4, () => this.audio.relight());

    const horn = smooth(0.1, 0.35, t) * (1 - smooth(3.0, 3.5, t));
    m.push = horn * (0.75 + 0.25 * Math.sin(t * 40)); m.shake = horn * 0.5 + 0.5 * smooth(5.2, 6.2, t) * (1 - smooth(8, 9.6, t)) + 0.25 * smooth(24.8, 25.2, t) * (1 - smooth(25.4, 27, t));
    m.swell = horn;
    m.flee = Math.max(smooth(0.2, 2.6, t) * (1 - smooth(27, 31, t)), t > 27 ? m.flee - dt * 0.12 : 0);
    const out = smooth(3.7, 5.0, t) * (1 - smooth(27.4, 28.4, t));
    const sputter = t < 5.4 || t > 27.3 ? 0.55 + 0.45 * Math.sin(t * 61) * Math.sin(t * 23) : 1;
    m.lamp = lerp(1 + horn * 0.5, 0, out) * (out > 0.02 && out < 0.98 ? sputter : 1);
    m.small = 1 - 0.45 * smooth(4.5, 6, t) * (1 - smooth(12, 14, t)) - 0.25 * smooth(24, 25, t) * (1 - smooth(27, 28.5, t));
    m.bio = 1 - smooth(3.6, 5.4, t) * (1 - smooth(27.5, 31, t));

    const come = smooth(6.4, 12.4, t) * (1 - smooth(25, 28.4, t)), breathe = Math.sin(t * 0.8) * 0.06;
    const r = lerp(46, 16.15, 1 - (1 - come) ** 1.7) + breathe, y = lerp(-6, 1.95, come) + Math.sin(t * 0.55) * 0.05;
    this.body.position.set(Math.cos(this.facing) * r, y, Math.sin(this.facing) * r);
    this.u.uNear.value = 0.75 * smooth(7.5, 12.5, t) * (1 - smooth(25, 28, t)); this.u.uSkinGlow.value = 0.9 * smooth(6.6, 8.5, t) * (1 - smooth(26, 28.4, t)) * (1 + 1.4 * smooth(19, 20, t) * (1 - smooth(23, 24, t))); this.u.uFlush.value = smooth(18.8, 20, t) * (1 - smooth(23.2, 24.6, t)) + 0.6 * smooth(12.3, 12.8, t) * (1 - smooth(13.4, 15, t));

    this.body.updateMatrixWorld(); this.eye.getWorldPosition(this.eyeWorld); this.watching = smooth(8.5, 10.5, t) * (1 - smooth(26, 27, t));
    // it looks about, then at you
    const look = this.eye.worldToLocal(camera.position.clone()).normalize(), search = 1 - smooth(13.6, 14.6, t);
    look.x += search * Math.sin((t - 12) * 2.6) * 0.5; look.y += search * Math.cos((t - 12) * 1.7) * 0.22; look.normalize();
    look.z = Math.max(look.z, 0.5); look.normalize(); this.gaze.lerp(look, 1 - Math.exp(-dt * 9)); const jit = Math.floor(time * 2.3); this.e.uGaze.value.copy(this.gaze); this.e.uGaze.value.x += Math.sin(jit * 12.9) * 0.012; this.e.uGaze.value.y += Math.sin(jit * 7.7) * 0.01;
    this.e.uPupil.value = 0.28 + 0.62 * (1 - smooth(12.4, 13.8, t)) + 0.38 * smooth(14.4, 15.6, t) + 0.03 * Math.sin(t * 1.3);
    const blink = (at: number, w = 0.32) => Math.exp(-(((t - at) / w) ** 2) * 2);
    const open = smooth(12.2, 13.4, t) * (1 - smooth(24.2, 24.9, t)) * (1 - Math.min(1, blink(15.4, 0.2) + blink(22.6, 0.75)));
    this.lids[0].rotation.x = lerp(0.12, -0.80, open); this.lids[1].rotation.x = lerp(-0.04, 0.72, open);

    const o = new THREE.Object3D(), inv = new THREE.Vector3(); let k = 0;
    this.arms.forEach((arm, i) => {
      const reach = smooth(7.8 + i * 0.35, 12.2 + i * 0.3, t) * (1 - smooth(24.6 + (i % 3) * 0.3, 27.2 + (i % 3) * 0.3, t));
      const tap = i === 0 ? Math.max(0, ...[16.0, 16.7, 17.4].map((q) => smooth(q - 0.34, q - 0.12, t) * (1 - smooth(q - 0.08, q, t)))) : 0;
      arm.update(time, reach, tap);
      for (let s = 0; s < Arm.SUCK; s++) for (const side of [-1, 1]) {
        const f = 26 + s * 2.3 + (side > 0 ? 1.1 : 0), a = Math.min(Arm.SEG - 1, Math.floor(f)), p = arm.pts[a], q = arm.pts[a + 1], rad = arm.radius[a];
        o.position.copy(p).lerp(q, f - Math.floor(f)); inv.set(-p.x, 0, -p.z).normalize();
        const T = q.clone().sub(p).normalize(), S = new THREE.Vector3().crossVectors(T, inv).normalize(), B = new THREE.Vector3().crossVectors(S, T);
        o.position.addScaledVector(B, rad * 0.74).addScaledVector(S, side * rad * 0.46); o.lookAt(o.position.clone().add(B)); o.scale.setScalar(rad * 0.43); o.updateMatrix(); this.suckers.setMatrixAt(k++, o.matrix);
      }
    });
    this.suckers.instanceMatrix.needsUpdate = true;
    if (t > 28.6) { this.active = false; this.group.visible = false; }
  }

  /** Where its suckers held the glass, rings remain for a while. */
  private leaveMarks() {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), o = new THREE.Object3D();
    for (let i = 0; i < this.suckers.count; i++) {
      this.suckers.getMatrixAt(i, m); m.decompose(p, q, s); const a = Math.atan2(p.z, p.x), r = Math.hypot(p.x, p.z), g = glassR(a), sector = Math.round(a / (Math.PI / 6)) * (Math.PI / 6);
      const on = r < g + 0.16 && p.y > 0.6; o.position.set(Math.cos(a) * (g - 0.015), p.y, Math.sin(a) * (g - 0.015)); o.lookAt(o.position.x - Math.cos(sector), p.y, o.position.z - Math.sin(sector)); o.scale.setScalar(on ? s.x : 0); o.updateMatrix(); this.marks.setMatrixAt(i, o.matrix);
    }
    this.marks.instanceMatrix.needsUpdate = true; this.markLife.value = 1; this.marks.visible = true;
  }
}
