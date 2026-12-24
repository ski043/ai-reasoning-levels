import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { RoomAudio } from "./audio";
import { type Night, createBoards } from "./boards";
import { Keeper } from "./keeper";
import { type Model, loadModel } from "./model";
import { PX, createOcean } from "./ocean";
import { LAMP_Y, NOISE, U, lerp, smooth } from "./shared";

export type SpotId = "lamp" | "horn" | "log" | "bed" | "bath" | "telescope" | "chair" | "gramophone" | "slate";
export type Spot = { id: SpotId; label: string; at: THREE.Vector3; size: [number, number, number] };
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export const SPOTS: Spot[] = [
  { id: "lamp", label: "Light switch", at: v(1.6, 1.24, -2.12), size: [0.6, 1.0, 0.6] },
  { id: "log", label: "Keeper’s log: book a stay", at: v(-1.6, 1.12, -2.12), size: [0.9, 0.6, 0.8] },
  { id: "horn", label: "Red button", at: v(3.16, 1.0, 1.1), size: [0.8, 1.1, 0.8] },
  { id: "bed", label: "Lie down", at: v(0, 0.75, 0), size: [2.4, 0.7, 2.4] },
  { id: "bath", label: "Get in the bath", at: v(-3.55, 0.5, 1.0), size: [1.1, 0.9, 1.8] },
  { id: "telescope", label: "Telescope", at: v(-1.0, 1.3, 3.75), size: [0.5, 0.7, 1.4] },
  { id: "chair", label: "Sit by the window", at: v(1.35, 0.7, 3.35), size: [0.95, 1.1, 0.9] },
  { id: "gramophone", label: "Gramophone", at: v(3.95, 1.0, -1.35), size: [0.8, 1.4, 0.8] },
  { id: "slate", label: "Free nights", at: v(-0.99, 1.52, -4.98), size: [0.62, 0.9, 0.16] },
];
type View = { pos: THREE.Vector3; look: THREE.Vector3; fov?: number };
const VIEWS: Partial<Record<SpotId, View>> = {
  log: { pos: v(-1.22, 1.66, -2.74), look: v(-1.62, 1.02, -2.08), fov: 58 },
  bed: { pos: v(0, 0.98, 0.72), look: v(0, 3.4, 0.1), fov: 74 },
  bath: { pos: v(-3.36, 1.10, 1.56), look: v(-7, 1.35, -1.2), fov: 66 },
  telescope: { pos: v(-0.98, 1.5, 4.75), look: v(5, 0.9, 40), fov: 21 },
  chair: { pos: v(1.38, 1.18, 3.42), look: v(1.0, 1.6, 12), fov: 66 },
  slate: { pos: v(-0.86, 1.6, -3.95), look: v(-0.99, 1.5, -5), fov: 58 },
};
const SOLID: [number, number, number][] = [[0, 0, 1.86], [-1.6, -2.12, 0.55], [1.6, -2.12, 0.46], [3.25, 1.15, 0.66], [3.05, 1.7, 0.4], [-3.45, 1.45, 0.72], [-3.65, 0.6, 0.72], [-3.05, -0.55, 0.42], [-1, 3.75, 0.6], [1.35, 3.35, 0.66], [2.15, 3.15, 0.42], [3.95, -1.35, 0.6]];

export type EngineEvents = {
  progress(f: number): void;
  ready(): void;
  spot(id: SpotId): void;
  lamp(on: boolean): void;
  view(id: SpotId | null): void;
  caption(text: string | null): void;
};

export class RoomEngine {
  audio = new RoomAudio();
  boards = createBoards();
  lampOn = true;
  view: SpotId | null = null;
  markers: Partial<Record<SpotId, HTMLElement>> = {};
  /** Set while a panel covers the room, so keys and clicks do not reach it. */
  paused = false;
  touring = true;

  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(62, 1, 0.05, 400);
  private composer!: EffectComposer; private bloom!: UnrealBloomPass; private final!: ShaderPass; private ocean = createOcean(); private keeper = new Keeper(this.audio); private model!: Model;
  private envOn!: THREE.Texture; private envOff!: THREE.Texture;
  private pos = v(0, 1.65, -4.45); private yaw = 0; private pitch = -0.03; private vyaw = 0; private vpitch = 0; private vel = v(0, 0, 0); private goal: THREE.Vector3 | null = null; private goalSpot: SpotId | null = null;
  private fly: { t: number; d: number; p0: THREE.Vector3; q0: [number, number]; f0: number; to: View; q1: [number, number]; done?: () => void } | null = null; private back: { pos: THREE.Vector3; yaw: number; pitch: number } | null = null; private fov = 62;
  private keys = new Set<string>(); private drag: { x: number; y: number; moved: number; id: number } | null = null; private lastDrag = -9; private hover: SpotId | null = null; private mouse: { x: number; y: number } | null = null;
  private lamp = 1; private lampT = 9; private bio = 0; private spin = 1; private buttonT = 9; private leverA = 0.62; private exposure = 1; private bob = 0; private stepAt = 0; private raf = 0; private last = 0; private time = 0; private slow = 0; private frames = 0; private ratio = 1; private dead = false; private captionAt: [number, string | null][] = []; private dust!: THREE.Points; private cursor!: THREE.Mesh; private flame!: THREE.Mesh;

  constructor(private host: HTMLElement, private on: EngineEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NoToneMapping; this.host.appendChild(this.renderer.domElement); this.renderer.domElement.tabIndex = -1;
    this.camera.rotation.order = "YXZ";
  }

  async start() {
    this.model = await loadModel(this.boards.textures, (f) => !this.dead && this.on.progress(f)); if (this.dead) return;
    this.scene.add(this.ocean.group, this.model.group, this.keeper.group, this.keeper.glassMarks, this.flameMesh(), this.dustMotes());
    this.cursor = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.16, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, depthWrite: false })); this.cursor.position.y = 0.03; this.scene.add(this.cursor);

    // Let the room see itself, so that brass reflects the real windows and lamp.
    const pm = new THREE.PMREMGenerator(this.renderer), snap = (lamp: number, sea: number, bio: number) => {
      U.uLamp.value = lamp; U.uSea.value = sea; U.uBio.value = bio; let tex: THREE.Texture | null = null;
      for (let i = 0; i < 2; i++) { this.scene.environment = tex; tex = pm.fromScene(this.scene, 0.01, 0.1, 300, { size: 256, position: v(0.4, 1.9, -2.9) }).texture; }
      return tex!;
    };
    this.envOn = snap(1, 1, 0); this.envOff = snap(0, 1.5, 1); this.scene.environment = this.envOn; U.uLamp.value = 1; U.uSea.value = 1; U.uBio.value = 0;

    const size = new THREE.Vector2(2, 2);
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(size, 0.42, 0.75, 0.9);
    this.final = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uTime: U.uTime, uExp: { value: 1 }, uScope: { value: 0 }, uAspect: { value: 1 }, uFade: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: `${NOISE} uniform sampler2D tDiffuse; uniform float uTime,uExp,uScope,uAspect,uFade; varying vec2 vUv;
        vec3 aces(vec3 x){ mat3 a=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x=a*x; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081); return clamp(b*x,0.,1.); }
        void main(){ vec2 q=vUv-.5; float r2=dot(q,q); vec2 ca=q*r2*(.006+uScope*.02); vec3 c=vec3(texture2D(tDiffuse,vUv-ca).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv+ca).b);
        c=aces(c*uExp*1.25); c=mix(c,c*vec3(.96,1.0,1.03),.5); c=pow(c,vec3(1./2.2)); c*=1.-r2*.62;
        float s=length(q*vec2(uAspect,1.)); c*=mix(1.,smoothstep(.485,.465,s)*(1.-.5*smoothstep(.36,.47,s)),uScope);
        c+=(hash(gl_FragCoord.xy+fract(uTime)*91.)-.5)*.022; gl_FragColor=vec4(c*uFade,1.); }` });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // One bad pixel would be smeared across the screen by the bloom, so none may reach it.
    this.composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; bvec3 ok=lessThan(abs(c),vec3(1e4)); gl_FragColor=vec4(all(ok)?clamp(c,0.,40.):vec3(0.),1.); }` })); this.composer.addPass(this.bloom); this.composer.addPass(this.final);
    this.ratio = Math.min(window.devicePixelRatio || 1, 1.5); this.resize(); this.listen();
    this.keeper.group.visible = true; this.renderer.compile(this.scene, this.camera); this.keeper.group.visible = false; // no hitch when it first appears
    this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); this.on.ready();
  }

  setNights(nights: Night[], price: number) { this.boards.update(nights, price); }

  dispose() {
    this.dead = true; cancelAnimationFrame(this.raf); this.audio.dispose(); this.cleanup.forEach((f) => f()); this.renderer.domElement.remove(); this.composer?.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); if (m.material) for (const x of [m.material].flat()) x.dispose(); }); this.renderer.dispose();
  }

  /* ---------- things guests can do ---------- */

  enter() { this.touring = false; this.audio.start(); this.audio.page(); this.vyaw = this.vpitch = 0; this.flyTo({ pos: v(0, 1.65, -4.4), look: v(0, 1.72, 0), fov: 62 }, 2.2); }

  setLamp(on: boolean) {
    this.audio.start(); this.lampOn = on; this.lampT = 0; this.audio.lever(on); this.on.lamp(on);
    this.say([[0.8, on ? null : "The stars overhead were painted by the keeper."], [6, null]]);
  }

  pressButton() {
    this.audio.start(); this.audio.click(); this.buttonT = 0;
    if (!this.keeper.summon()) return;
    this.say([[4.2, "Something has heard you."], [8.5, null], [15.8, "It wants to know who rang."], [20, null], [22.4, "Goodnight, keeper."], [26, null]]);
  }

  use(id: SpotId) {
    if (this.fly && this.fly.d > 0 && this.fly.t < this.fly.d * 0.5) return;
    this.goal = null; this.goalSpot = null;
    if (id === "lamp") this.setLamp(!this.lampOn);
    else if (id === "horn") this.pressButton();
    else if (id === "gramophone") this.audio.toggleMusic();
    else {
      if (this.view === id) return;
      if (!this.view) this.back = { pos: this.pos.clone(), yaw: this.yaw, pitch: this.pitch };
      this.view = id; this.on.view(id); this.flyTo(VIEWS[id]!, id === "log" ? 1.1 : 1.7, () => { if (id === "bath") this.audio.splash(); }); if (id === "log") this.audio.page();
    }
    this.on.spot(id);
  }

  leave() {
    if (!this.view || !this.back) return; const b = this.back; this.view = null; this.back = null; this.on.view(null);
    this.flyTo({ pos: b.pos, look: b.pos.clone().add(v(Math.sin(b.yaw) * Math.cos(b.pitch), Math.sin(b.pitch), Math.cos(b.yaw) * Math.cos(b.pitch))), fov: 62 }, 1.3);
  }

  private say(lines: [number, string | null][]) { this.captionAt = lines.map(([t, s]) => [this.time + t, s]); }

  private flyTo(to: View, d: number, done?: () => void) {
    const e = to.look.clone().sub(to.pos).normalize(); let yaw = Math.atan2(e.x, e.z); const pitch = Math.asin(e.y); yaw = this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.fly = { t: 0, d, p0: this.pos.clone(), q0: [this.yaw, this.pitch], f0: this.fov, to, q1: [yaw, pitch], done }; this.vel.set(0, 0, 0);
  }

  /* ---------- input ---------- */

  private cleanup: (() => void)[] = [];
  private listen() {
    const el = this.renderer.domElement, add = <K extends string>(t: EventTarget, k: K, f: (e: never) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.cleanup.push(() => t.removeEventListener(k, f as EventListener, o)); };
    const ro = new ResizeObserver(() => this.resize()); ro.observe(this.host); this.cleanup.push(() => ro.disconnect());
    add(el, "pointerdown", (e: PointerEvent) => { if (this.touring || e.button > 0) return; this.audio.start(); el.focus({ preventScroll: true }); this.drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId }; try { el.setPointerCapture(e.pointerId); } catch {} });
    add(el, "pointermove", (e: PointerEvent) => {
      this.mouse = { x: e.clientX, y: e.clientY }; const d = this.drag; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; d.moved += Math.abs(dx) + Math.abs(dy);
      if (d.moved > 5) { const s = 0.0034 * (this.fov / 62); this.vyaw += dx * s * 9; this.vpitch += dy * s * 9; this.lastDrag = this.time; }
    });
    add(el, "pointerup", (e: PointerEvent) => { const d = this.drag; this.drag = null; if (d && d.moved <= 5) this.click(e.clientX, e.clientY); });
    add(el, "pointercancel", () => { this.drag = null; }); add(el, "pointerleave", () => { this.mouse = null; });
    add(el, "wheel", (e: WheelEvent) => { e.preventDefault(); if (this.view === "telescope" && this.fly === null) this.fov = Math.min(30, Math.max(6, this.fov + e.deltaY * 0.012)); }, { passive: false });
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement)?.closest?.("input,textarea,select,button,[role=dialog]");
    add(window, "keydown", (e: KeyboardEvent) => {
      if (this.touring || this.paused || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.code;
      if (k === "Escape") { this.leave(); return; }
      if (/^(Key[WASDQE]|Arrow)/.test(k) && !((e.target as HTMLElement)?.tagName === "INPUT")) { if (k.startsWith("Arrow")) e.preventDefault(); if (this.view && !/Key[QE]/.test(k)) { this.leave(); return; } this.keys.add(k); this.goal = null; }
      if (k === "KeyL" && !e.repeat) this.use("lamp"); if (k === "KeyB" && !e.repeat) this.use("log");
      if ((k === "Enter" || k === "Space") && !typing(e) && !e.repeat) { const r = this.host.getBoundingClientRect(); this.click(r.left + r.width / 2, r.top + r.height / 2); }
    });
    add(window, "keyup", (e: KeyboardEvent) => this.keys.delete(e.code)); add(window, "blur", () => this.keys.clear());
  }

  private ray = new THREE.Raycaster(); private box = new THREE.Box3();
  private pick(x: number, y: number): { spot: SpotId | null; floor: THREE.Vector3 | null } {
    const r = this.renderer.domElement.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    let best = Infinity, spot: SpotId | null = null; const hit = v(0, 0, 0);
    for (const s of SPOTS) { if (s.id === this.view) continue; this.box.setFromCenterAndSize(s.at, v(...s.size)); if (this.ray.ray.intersectBox(this.box, hit)) { const d = hit.distanceTo(this.camera.position); if (d < best) { best = d; spot = s.id; } } }
    if (spot) return { spot, floor: null }; const o = this.ray.ray; if (o.direction.y < -0.03) { const t = -o.origin.y / o.direction.y, p = o.origin.clone().addScaledVector(o.direction, t); if (Math.hypot(p.x, p.z) < 4.9) return { spot: null, floor: p }; } return { spot: null, floor: null };
  }
  private click(x: number, y: number) {
    if (this.paused || this.touring) return; const { spot, floor } = this.pick(x, y);
    if (spot) this.use(spot); else if (this.view && this.view !== "telescope") this.leave(); else if (floor && !this.view) { this.goal = this.free(floor.setY(1.65)); }
  }
  private free(p: THREE.Vector3) {
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 12; i++) { const a = (-i * Math.PI) / 6, lim = i === 2 || i === 4 ? 4.3 : i === 3 ? 4.62 : 4.62, d = p.x * Math.cos(a) + p.z * Math.sin(a) - lim; if (d > 0) { p.x -= Math.cos(a) * d; p.z -= Math.sin(a) * d; } }
      for (const [x, z, r] of SOLID) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || 1e-3; if (d < r) { p.x = x + (dx / d) * r; p.z = z + (dz / d) * r; } }
    } return p;
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight); if (!this.composer) return; this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h); this.composer.setPixelRatio(this.ratio); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.final.uniforms.uAspect.value = w / h; PX.value = h * this.ratio; this.camera.updateProjectionMatrix();
  }

  /* ---------- little extras ---------- */

  private flameMesh() {
    this.flame = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.24, 6, 18), new THREE.ShaderMaterial({ uniforms: U, vertexShader: `varying vec3 n; void main(){ n=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: `uniform float uLamp; uniform vec3 uLampCol; varying vec3 n; void main(){ gl_FragColor=vec4(mix(vec3(.03,.028,.025),uLampCol*vec3(1.1,1.2,1.4)*26.*uLamp,clamp(uLamp*3.,0.,1.)),1.); }` })); this.flame.position.y = LAMP_Y; return this.flame;
  }
  private dustMotes() {
    const n = 420, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 4.8; p.set([Math.cos(a) * r, Math.random() * 4.6, Math.sin(a) * r], i * 3); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    this.dust = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...U, uPx: PX }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: `uniform float uTime,uPx,uPush,uLamp,uAng; varying float vA; void main(){ vec3 p=position; float s=fract(p.x*17.3+p.z*5.1); p.y=mod(p.y-uTime*.02*(.4+s)-uPush*.0,4.6); p.x+=sin(uTime*.13+s*40.)*.3; p.z+=cos(uTime*.11+s*60.)*.3; vec4 q=viewMatrix*vec4(p,1.); float d=-q.z; float a=atan(p.z,p.x),k=abs(mod(a-uAng+.7853982,1.5707963)-.7853982); vA=(.10+1.1*exp(-k*k*60.)*exp(-pow((p.y-3.5)*1.6,2.)))*uLamp*smoothstep(.3,1.2,d); gl_Position=projectionMatrix*q; gl_PointSize=clamp(uPx*.006*(.5+s)/d,1.,7.); }`, fragmentShader: `uniform vec3 uLampCol; varying float vA; void main(){ gl_FragColor=vec4(uLampCol*vA*smoothstep(.5,.1,length(gl_PointCoord-.5)),1.); }` })); this.dust.frustumCulled = false; this.dust.renderOrder = 7; return this.dust;
  }

  /* ---------- every frame ---------- */

  private frame = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.frame); const raw = (now - this.last) / 1000, dt = Math.min(0.05, Math.max(0.0001, raw)); this.last = now; this.time += dt; U.uTime.value = this.time;
    this.adapt(raw); this.lights(dt); this.keeper.update(dt, this.time, this.camera); this.ocean.flee.value = this.keeper.mood.flee; this.ocean.update(dt, this.time); this.move(dt); this.props(dt);
    if (this.captionAt.length && this.time >= this.captionAt[0][0]) this.on.caption(this.captionAt.shift()![1]);
    const f = this.camera.getWorldDirection(v(0, 0, 0)); this.audio.update(dt, this.camera.position, f); this.point(); this.composer.render(dt);
  };

  /** Slow machine? Draw fewer pixels rather than fewer frames. */
  private adapt(raw: number) {
    if (raw > 0.25) return; this.slow += raw; if (++this.frames < 50) return; const avg = this.slow / this.frames; this.frames = this.slow = 0; const max = Math.min(window.devicePixelRatio || 1, 1.5);
    const next = avg > 0.0215 ? Math.max(0.6, this.ratio * 0.86) : avg < 0.0125 && this.time > 20 && this.ratio < max ? Math.min(max, this.ratio * 1.06) : this.ratio; if (Math.abs(next - this.ratio) > 0.01) { this.ratio = next; this.resize(); }
  }

  private lights(dt: number) {
    const m = this.keeper.mood; this.lampT += dt; const t = this.lampT;
    const target = this.lampOn ? (t < 0.25 ? 0 : t < 1.3 ? 0.16 + 0.5 * Math.max(0, Math.sin(t * 34) * Math.sin(t * 11)) : 1) : 0; this.lamp += (target - this.lamp) * (1 - Math.exp(-dt * (this.lampOn ? (t < 1.3 ? 26 : 3.4) : 5)));
    const lamp = this.lamp * m.lamp * (1 + 0.012 * Math.sin(this.time * 9) * Math.sin(this.time * 3.1)); this.bio += ((1 - Math.min(1, this.lamp)) - this.bio) * (1 - Math.exp(-dt * (this.lampOn ? 2.5 : 0.7)));
    U.uLamp.value = lamp; U.uSmall.value = m.small; U.uBio.value = this.bio * m.bio; U.uSea.value = lerp(1, 1.75, this.bio) * lerp(0.55, 1, m.bio); U.uPush.value += (m.push - U.uPush.value) * (1 - Math.exp(-dt * 8)); this.model.domeGlow.emissiveIntensity = 0.85 * this.bio * lerp(0.4, 1, m.bio);
    this.scene.environment = lamp > 0.3 ? this.envOn : this.envOff; this.scene.environmentIntensity = lamp > 0.3 ? 0.35 + 0.65 * Math.min(1.4, lamp) : 1.15;
    this.exposure += (lerp(1.0, 1.55, Math.max(0, 1 - lamp)) - this.exposure) * (1 - Math.exp(-dt * 0.9)); this.final.uniforms.uExp.value = this.exposure * (1 + this.final.uniforms.uScope.value * 1.9); this.final.uniforms.uFade.value = Math.min(1, this.final.uniforms.uFade.value + dt * 0.7);
    this.spin += ((this.lampOn && lamp > 0.05 ? 1 : 0.12) - this.spin) * (1 - Math.exp(-dt * 0.8)); const a = dt * 0.155 * this.spin * (1 + m.swell * 2); U.uAng.value = (U.uAng.value - a) % (Math.PI * 2); this.model.nodes.lens.rotation.y += a; this.model.nodes.lensframe.rotation.y += a;
  }

  private rest: Record<string, THREE.Quaternion> = {}; private restPos = new Map<string, THREE.Vector3>();
  private props(dt: number) {
    const n = this.model.nodes, z = v(0, 0, 1), y = v(0, 1, 0); for (const k of ["lever", "record"]) this.rest[k] ??= n[k].quaternion.clone(); if (!this.restPos.has("button")) this.restPos.set("button", n.button.position.clone());
    this.leverA += ((this.lampOn ? 0.62 : -0.62) - this.leverA) * (1 - Math.exp(-dt * 11)); n.lever.quaternion.copy(this.rest.lever).multiply(new THREE.Quaternion().setFromAxisAngle(z, this.leverA));
    this.buttonT += dt; const p = this.buttonT < 0.09 ? this.buttonT / 0.09 : 1 - smooth(0.12, 0.45, this.buttonT); n.button.position.copy(this.restPos.get("button")!).y -= 0.022 * p;
    if (this.audio.music) n.record.rotateOnAxis(y, dt * 4.2);
  }

  private move(dt: number) {
    const F = this.fly;
    if (this.touring) { const a = this.time * 0.045; this.pos.set(Math.sin(a) * 1.0, 1.68 + Math.sin(this.time * 0.2) * 0.05, -4.35 + (1 - Math.cos(a)) * 0.4); this.yaw = -Math.sin(a) * 0.32; this.pitch = 0.05; }
    else if (F) {
      F.t += dt; const k = smooth(0, 1, F.t / F.d), arc = Math.sin(k * Math.PI); this.pos.lerpVectors(F.p0, F.to.pos, k); this.pos.y += arc * 0.10 * Math.min(2, F.p0.distanceTo(F.to.pos)); this.yaw = lerp(F.q0[0], F.q1[0], k); this.pitch = lerp(F.q0[1], F.q1[1], k); this.fov = lerp(F.f0, F.to.fov ?? 62, k); if (F.t >= F.d) { this.fly = null; F.done?.(); }
    } else {
      const K = this.keys, on = (...c: string[]) => (c.some((q) => K.has(q)) ? 1 : 0); if (this.paused) K.clear();
      this.yaw += (on("KeyQ") - on("KeyE") + (on("ArrowLeft") - on("ArrowRight"))) * dt * 1.7;
      if (!this.view) {
        const f = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown"), s = on("KeyA") - on("KeyD"), w = v(Math.sin(this.yaw) * f + Math.cos(this.yaw) * s, 0, Math.cos(this.yaw) * f - Math.sin(this.yaw) * s); if (w.lengthSq() > 1) w.normalize(); w.multiplyScalar(2.3);
        if (this.goal) {
          const g = this.goal.clone().sub(this.pos).setY(0), d = g.length(); if (d < 0.12) this.goal = null; else {
            g.divideScalar(d); // walk around whatever stands in the way
            for (const [x, z, r] of SOLID) { const ox = x - this.pos.x, oz = z - this.pos.z, along = ox * g.x + oz * g.z, od = Math.hypot(ox, oz); if (along > 0 && along < d + 0.2 && od < r + 0.5) { const side = ox * g.z - oz * g.x, miss = Math.abs(side); if (miss < r + 0.1) { const q = side > 0 ? -1 : 1, tx = (oz / od) * q, tz = (-ox / od) * q, dot = tx * g.x + tz * g.z; g.set(tx * (dot < -0.2 ? -1 : 1), 0, tz * (dot < -0.2 ? -1 : 1)); } } }
            w.copy(g.normalize()).multiplyScalar(Math.min(2.3, 0.6 + d * 2.4));
          }
        }
        this.vel.lerp(w, 1 - Math.exp(-dt * 9)); const before = this.pos.clone(); this.pos.addScaledVector(this.vel, dt); this.free(this.pos); const moved = before.distanceTo(this.pos);
        if (this.goal) { this.stuck = moved < dt * 0.15 ? this.stuck + dt : 0; if (this.stuck > 0.5) { this.goal = null; this.stuck = 0; } }
        this.bob += moved * 5.2; this.stepAt += moved; if (this.stepAt > 0.72) { this.stepAt = 0; this.audio.step(); } this.pos.y += (1.65 - this.pos.y) * (1 - Math.exp(-dt * 6));
      }
      if (this.keeper.watching > 0.01 && this.time - this.lastDrag > 1.6 && this.view !== "log") { // when it comes to the window, you cannot help but look
        const e = this.keeper.eyeWorld.clone().sub(this.camera.position), l = e.length(), dy = Math.atan2(e.x, e.z) - this.yaw, k = (1 - Math.exp(-dt * 1.6)) * this.keeper.watching; if (l > 3) { this.yaw += Math.atan2(Math.sin(dy), Math.cos(dy)) * k; this.pitch += (Math.asin(e.y / l) - this.pitch) * k; }
      }
    }
    if (!this.touring) { const d = Math.exp(-dt * 9); this.yaw += this.vyaw * dt; this.pitch += this.vpitch * dt; this.vyaw *= d; this.vpitch *= d; }
    this.pitch = Math.max(-1.35, Math.min(1.5, this.pitch)); const sh = this.keeper.mood.shake, T = this.time, walk = Math.min(1, this.vel.length() / 2);
    this.camera.position.copy(this.pos); this.camera.position.y += Math.sin(this.bob) * 0.014 * walk + Math.sin(T * 0.7) * 0.004; this.camera.position.x += Math.sin(T * 47) * 0.008 * sh; this.camera.position.y += Math.sin(T * 53 + 1) * 0.008 * sh;
    this.camera.rotation.set(-0 + this.pitch, this.yaw + Math.PI, Math.sin(T * 37) * 0.0025 * sh); if (this.camera.fov !== this.fov) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); } this.camera.updateMatrixWorld();
    this.final.uniforms.uScope.value += ((this.view === "telescope" && !(this.fly && this.fly.t < this.fly.d * 0.7) ? 1 : 0) - this.final.uniforms.uScope.value) * (1 - Math.exp(-dt * 7));
  }
  private stuck = 0;

  /** Hover state, and the small brass markers that float over everything you can use. */
  private point() {
    const el = this.renderer.domElement, active = !this.touring && !this.paused; let floor: THREE.Vector3 | null = null; this.hover = null;
    if (active && this.mouse && !this.drag) { const h = this.pick(this.mouse.x, this.mouse.y); this.hover = h.spot; floor = this.view ? null : h.floor; }
    el.style.cursor = this.drag ? "grabbing" : this.hover ? "pointer" : active ? "grab" : "default"; const c = this.cursor.material as THREE.MeshBasicMaterial; c.opacity += ((floor || this.goal ? 0.55 : 0) - c.opacity) * 0.2; if (this.goal) this.cursor.position.set(this.goal.x, 0.03, this.goal.z); else if (floor) this.cursor.position.set(floor.x, 0.03, floor.z);
    const w = el.clientWidth, h = el.clientHeight, q = v(0, 0, 0);
    for (const s of SPOTS) {
      const m = this.markers[s.id]; if (!m) continue; q.copy(s.at); q.y += s.id === "bed" ? 0.25 : s.id === "lamp" ? 0.52 : s.id === "log" ? 0.12 : s.id === "horn" ? 0.12 : s.size[1] * 0.38; const d = q.distanceTo(this.camera.position); q.project(this.camera);
      const show = active && !this.view && !this.keeper.active && q.z < 1 && Math.abs(q.x) < 1.02 && Math.abs(q.y) < 1.02 && !this.fly; m.style.visibility = show ? "visible" : "hidden"; if (show) { m.style.transform = `translate(${((q.x + 1) / 2) * w}px,${((1 - q.y) / 2) * h}px)`; m.style.zIndex = String(100 - Math.round(d * 10)); m.dataset.on = String(this.hover === s.id || (d < 2 && s.id !== "bed")); }
    }
  }

  /** For tests: what is going on right now. */
  get debug() { return { pos: this.pos.toArray(), yaw: this.yaw, pitch: this.pitch, lamp: this.lamp, keeper: this.keeper.active, keeperT: this.keeper.t, ratio: this.ratio, view: this.view, info: this.renderer.info.render, setPose: (p: [number, number, number], yaw: number, pitch: number) => { this.pos.set(...p); this.yaw = yaw; this.pitch = pitch; this.fly = null; } }; }
}
