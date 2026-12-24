import * as THREE from "three";
import type { Engine } from "./engine";
import { clearance, type Spot } from "./walk";

/** Places worth standing at. The buttons at the bottom of the page lead to some of them. */
export const STATIONS = {
  door: { at: [0, 3.2], look: [0, 1.66, -3.6] },
  window: { at: [0, -2.6], look: [0, 1.72, -6.5] },
  button: { at: [0, -1.12], eye: 1.56, look: [0, 1.08, -2.3] },
  switch: { at: [0.78, 2.7], eye: 1.46, look: [0.86, 1.29, 3.6], zoom: 1.9 },
  board: { at: [1.72, 1.98], look: [3.1, 1.5, 2.03] },
  desk: { at: [1.98, 1.95], eye: 1.5, look: [2.78, 0.72, 2.42], zoom: 1.15 },
  letter: { at: [2.1, 2.95], eye: 1.44, look: [2.675, 0.755, 2.805], zoom: 2.7 },
  map: { at: [-1.72, 2.35], look: [-1.72, 1.56, 3.6], zoom: 1.35 },
  gauge: { at: [1.72, 2.5], look: [1.72, 1.56, 3.6], zoom: 1.5 },
  lift: { at: [0, 1.75], look: [0, 1.86, 3.6] },
  visor: { at: [-1.62, -2.02], eye: 1.68, look: [-2.29, 1.7, -2.74], zoom: 1.5 },
  gramophone: { at: [-2.05, 2.1], look: [-2.88, 1.1, 1.5] },
  stockings: { at: [1.35, -0.1], look: [3.0, 1.55, 0.5] },
  chair: { at: [1.89, 0.27], seat: [2.2, 0.95], eye: 1.14, look: [1.15, 1.08, -2.0] },
  bed: { at: [-1.42, -1.2], seat: [-2.4, -1.5], eye: 0.98, look: [-1.5, 3.0, 1.2] },
} satisfies Record<string, Spot>;
export type Station = keyof typeof STATIONS;

export type Panel = "nights" | "stays";

type Handle = {
  label: () => string;
  act: () => void;
  shape: THREE.Mesh;
  /** The thing it moves with. */
  thing?: string;
  offset?: THREE.Vector3;
};

const GIFTS = ["It ticks. Politely.", "Something in there is still swimming.", "It says “Do not open until the 25/12”. So does the floor number.", "It is warm. You decide not to ask.", "It rattles like forty-one wine gums.", "It hums the first bar, then stops when you listen.", "Socks. Eight of them.", "Light as air. At this depth that is an expensive present."];

const STARS = "Most of them are paint. The ones that move are not.";

export class Touch {
  readonly ring: THREE.Mesh;
  private handles: Handle[] = [];
  private shapes = new THREE.Group();
  private ray = new THREE.Raycaster();
  private floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private over: Handle | null = null;
  private spot: THREE.Vector3 | null = null;
  private wobble = new Map<string, number>();
  private squeeze = -9;
  private spin = 0;
  private playing = false;
  private lift = { from: -100, needle: 0 };
  private turned = -100;
  private tapped = -100;
  private lit = true;
  private seen = new Set<string>();

  constructor(private e: Engine) {
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        name: "footprint",
        uniforms: { uTime: e.U.uTime, uShow: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vQ; void main() { vQ = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying vec2 vQ; uniform float uTime, uShow;
void main() {
  float r = length(vQ), a = smoothstep(.09, .0, abs(r - .74)) + .35 * smoothstep(.05, .0, abs(r - .56 - .04 * sin(uTime * 2.4)));
  gl_FragColor = vec4(vec3(1., .72, .36) * a * .34 * uShow, 1.);
}`,
      }),
    );
    ring.position.y = 0.012;
    ring.renderOrder = 18;
    this.ring = ring;
    this.furnish();
    for (const h of this.handles) this.shapes.add(h.shape);
  }

  // ------------------------------------------------------- what there is

  private add(shape: THREE.BufferGeometry, at: THREE.Vector3 | [number, number, number], label: string | (() => string), act: () => void, thing?: string) {
    const mesh = new THREE.Mesh(shape);
    const p = Array.isArray(at) ? new THREE.Vector3(...at) : at.clone();
    mesh.position.copy(p);
    const home = thing ? this.e.things.get(thing)?.home : undefined;
    this.handles.push({ label: typeof label === "string" ? () => label : label, act, shape: mesh, thing: home ? thing : undefined, offset: home ? p.sub(home) : undefined });
    return mesh;
  }

  private furnish() {
    const e = this.e;
    const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
    const ball = (r: number) => new THREE.SphereGeometry(r, 12, 8);
    const pole = (r: number, h: number) => new THREE.CylinderGeometry(r, r, h, 14);
    const home = (name: string) => e.things.get(name)!.home;
    const under = () => e.U.uLevel.value > 0.4;
    const say = (dry: string, wet?: string) => e.onSay(under() && wet ? wet : dry);
    const go = (s: Station) => e.guest.goTo(STATIONS[s]);

    // ---- the four things nobody should miss
    this.add(pole(0.2, 0.36), [0, 0.95, -2.02], () => (e.flood.running ? "Pull the plug" : "Please do not press"), () => e.press());
    this.add(pole(0.14, 0.8), [0, 0.4, -2.02], "Please do not press", () => e.press());
    for (const [x, y, z, w, d] of [[-3.04, 1.32, -2.34, 0.2, 0.34], [0.86, 1.28, 3.54, 0.34, 0.2]]) this.add(box(w, 0.42, d), [x, y, z], () => (e.on ? "Lamps off" : "Lamps on"), () => e.toggle());
    this.add(new THREE.CylinderGeometry(1.5, 1.5, 0.1, 40).rotateX(Math.PI / 2), [0, 1.9, -3.6], () => (e.guest.isAt(STATIONS.window) ? "Knock on the glass" : "Look outside"), () => this.knock());
    this.add(box(0.12, 0.92, 1.12), [3.06, 1.475, 2.03], "See the free nights", () => {
      go("board");
      e.onOpen("nights");
    });

    // ---- the desk
    this.add(box(0.5, 0.14, 0.42), [2.75, 0.8, 2.36], "Open the register", () => {
      go("desk");
      e.onSound("paper");
      e.onOpen("stays");
    });
    this.add(box(0.3, 0.09, 0.3), [2.675, 0.78, 2.805], "Read the letter", () => {
      go("letter");
      e.onSound("paper");
    });
    this.add(ball(0.09), home("bell"), "Ring for the bellhop", () => {
      e.onSound("bell");
      this.wobble.set("bell", e.time);
      if (e.flood.running) return say("He is under water already. So are you.");
      if (e.otto.here) {
        e.otto.salute(e.time);
        return say("Otto, at your service. With every arm.");
      }
      say(e.on ? "The bellhop is shy. Try again with the lamps off." : "He is on his way. Watch the window.");
    });

    // ---- the walls
    this.add(box(0.98, 0.7, 0.08), [-1.72, 1.56, 3.56], "Study the plan", () => {
      if (e.guest.isAt(STATIONS.map)) say("You are at the very bottom. There is a small red arrow, and it means it.");
      go("map");
    });
    this.add(pole(0.24, 0.1).rotateX(Math.PI / 2), [1.72, 1.56, 3.55], "Tap the gauge", () => {
      go("gauge");
      this.tapped = e.time;
      e.onSound("tap");
      say("2,512 metres. That is twenty-five twelfths, or Christmas.");
    });
    const call = () => {
      if (e.time - this.lift.from < 16) return say("It is on its way. It has always been on its way.");
      if (!e.guest.isAt(STATIONS.lift)) go("lift");
      this.lift.from = e.time;
      e.onSound("lift");
      say("Somebody in the lobby was faster. It will be back before you run out of biscuits.");
    };
    this.add(box(1.24, 2.2, 0.1), [0, 1.12, 3.58], "Call the lift", call);
    this.add(box(0.16, 0.2, 0.1), [-0.8, 1.27, 3.57], "Call the lift", () => {
      e.onSound("tap");
      call();
    });
    this.add(box(0.1, 0.5, 1.7), [2.98, 1.5, 0.62], "Count the stockings", () => say("Eight stockings. One octopus."));

    // ---- the stove
    this.add(pole(0.5, 1.3), [2.6, 1.55, -0.62], "Warm your hands", () => say("Delft tiles, 1912. The heating is one small volcano.", "Out at last. The volcano says it is only resting."));
    this.add(pole(0.46, 0.75), [2.6, 0.42, -0.62], "Warm your hands", () => say("No coal, no wood. It just happens to be a volcano.", "Out at last. The volcano says it is only resting."));
    const valve = e.valve;
    this.add(ball(0.17), valve, "Turn the valve", () => {
      if (under()) return say("Not under water. There are rules.");
      this.turned = e.time;
      e.onSound("volcano");
      say("The volcano says good evening.");
    });

    // ---- small things that react
    this.add(ball(0.3), home("cat"), "Stroke the cat", () => {
      e.onSound("purr");
      this.wobble.set("cat", e.time);
      say("She has slept through eleven floods. Shh.", "Still asleep. Professionals sleep anywhere.");
    }, "cat");
    this.add(ball(0.11), home("duck"), "Squeak", () => {
      this.squeeze = e.time;
      e.onSound("squeak");
      if (under()) say("The only thing in this room that goes up when the water does.");
    }, "duck");
    this.add(ball(0.1), home("mug").clone().add(new THREE.Vector3(0, 0.05, 0)), "Cocoa", () => say("Still hot. It is never anything else.", "Now it is quite a lot of cocoa."), "mug");
    this.add(ball(0.12), home("biscuits"), "Take a biscuit", () => {
      e.onSound("crunch");
      say("Shaped like starfish. The starfish chose the shape.", "Soggy. Worth it.");
    }, "biscuits");
    for (let i = 0; i < 8; i++)
      this.add(ball(i === 2 ? 0.15 : 0.19), home(`gift${i}`), "Shake the present", () => {
        this.wobble.set(`gift${i}`, e.time);
        e.onSound("rattle");
        e.onSay(GIFTS[i]);
      }, `gift${i}`);
    this.add(ball(0.3), [-2.3, 1.78, -2.78], () => (e.lodger.peeking ? "Say hello" : "Look into the helmet"), () => {
      if (!e.guest.isAt(STATIONS.visor)) go("visor");
      e.onSound("tap");
      say(this.first("visor") ? "Somebody lives in there. They pay in pearls." : "They would like you to knock first, next time.");
    });
    this.add(pole(0.3, 1.4), [-2.33, 0.78, -2.83], "Look into the helmet", () => go("visor"));
    this.add(box(0.4, 0.5, 0.5), [-2.86, 1.18, 1.5], () => (this.playing ? "Stop the record" : "Play a record"), () => {
      this.playing = !this.playing;
      e.onSound(this.playing ? "record" : "silence");
      if (this.playing && this.first("record")) say("At this depth everything plays a little slower.");
    });
    this.add(box(0.2, 0.16, 0.46), e.bottle, "Ship in a bottle", () => say("The last ship that came looking for the hotel."));
    this.add(box(0.7, 0.46, 0.36), home("suitcase"), "Whose suitcase?", () => say("Checked in for one night, in 1931. Asks for extra towels now and then."), "suitcase");
    this.add(pole(0.62, 1.2), [2.15, 1.5, -2.38], "Admire the tree", () => say(e.star.settled ? "Now it has everything." : "It has everything except a star. Otto has written to somebody about it."));
    this.add(pole(0.32, 0.8), [2.15, 2.5, -2.38], "Admire the tree", () => say(e.star.settled ? "A real one. She came up through the stove." : "It has everything except a star. Otto has written to somebody about it."));
    for (const s of [-1, 1]) this.add(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 20).rotateZ(Math.PI / 2), [s * 3.1, 1.5, -1.8], "Look outside", () => say("More sea. The management apologises for the repetition."));
    this.add(box(0.36, 0.3, 0.46), [-2.86, 0.6, 1.8], "Look through the records", () => say("Seventeen recordings of the same carol. The whale collects them.", "They still play. They always did sound like this."));
    this.add(box(0.36, 0.7, 1.36), [-2.92, 0.42, 1.8], "Read the spines", () => say("“Twenty Thousand Leagues Under the Sea”. Filed under local history.", "The ink does not run. Otto made it himself."));

    // ---- somewhere to stay for a while
    const settle = (s: "chair" | "bed", dry: () => string, here: string) => () => {
      if (e.flood.running) return e.onSay("Taken. By quite a lot of water.");
      if (e.guest.isResting(STATIONS[s])) return e.onSay(here);
      go(s);
      if (this.first(s)) e.onSay(dry());
    };
    const name = (s: "chair" | "bed", way: string) => () => (e.guest.isResting(STATIONS[s]) ? "Stay a little longer" : way);
    this.add(box(0.86, 0.62, 0.86), [2.22, 0.33, 1.0], name("chair", "Sit down"), settle("chair", () => "Two armrests. Otto would need four of these.", "Nobody has to get up. It is always evening down here."));
    this.add(box(0.7, 0.6, 0.34).rotateY(0.42), [2.36, 0.85, 1.3], name("chair", "Sit down"), settle("chair", () => "Two armrests. Otto would need four of these.", "Nobody has to get up. It is always evening down here."));
    this.add(box(1.36, 0.62, 2.3), [-2.42, 0.32, -0.88], name("bed", "Lie down"), settle("bed", () => (e.on ? "Now somebody only has to switch the lamps off." : STARS), "Nobody has to get up. It is always evening down here."));
    this.add(ball(0.4), home("chandelier"), () => (e.flood.running ? "Good evening" : "Look up"), () => say("Blown on the island of Murano, they say. They also say it blinked.", "She only pretends to be a lamp the rest of the year."), "chandelier");
  }

  /** True only once per thing. */
  private first(name: string) {
    if (this.seen.has(name)) return false;
    this.seen.add(name);
    return true;
  }

  private knock() {
    const e = this.e;
    if (!e.guest.isAt(STATIONS.window)) return e.guest.goTo(STATIONS.window);
    e.onSound("knock");
    if (e.flood.running) return;
    if (e.otto.here) {
      e.otto.salute(e.time);
      if (this.first("otto")) e.onSay("Otto, the bellhop. Eight arms, one cap, twenty-two years with the hotel.");
      return;
    }
    if (e.on) return e.onSay("Everybody out there is shy. Try it with the lamps off.");
    e.outside.ride(e.time);
    e.onSay("Look up, past the chapel. Somebody is working tonight.");
  }

  // ------------------------------------------------------------ fingers

  private aim(x: number, y: number) {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.e.guest.camera);
    this.shapes.updateMatrixWorld();
    const hit = this.ray.intersectObjects(this.shapes.children, false)[0];
    this.over = hit ? this.handles.find((h) => h.shape === hit.object)! : null;
    this.spot = null;
    if (!this.over) {
      const p = this.ray.ray.intersectPlane(this.floor, new THREE.Vector3());
      if (p && Math.abs(p.x) < 3 && Math.abs(p.z) < 3.5 && clearance(p.x, p.z) > 0.02) this.spot = p;
    }
  }

  /** What is under the pointer? */
  hover(x: number, y: number) {
    this.aim(x, y);
    return this.over?.label() ?? null;
  }

  leave() {
    this.over = this.spot = null;
  }

  press(x: number, y: number) {
    this.aim(x, y);
    if (this.over) this.over.act();
    else if (this.spot && !this.e.flood.running) this.e.guest.walkTo(this.spot.x, this.spot.z);
    else if (this.spot) this.e.guest.goTo({ at: [this.spot.x, this.spot.z], eye: 1.8, look: this.far(), glide: 0.8 });
  }

  /** Something straight ahead, so that nobody is turned around while floating. */
  private far(): [number, number, number] {
    const d = this.e.guest.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(9).add(this.e.guest.position);
    return [d.x, d.y, d.z];
  }

  get music() {
    return this.playing;
  }

  // ------------------------------------------------------------- moving

  update(dt: number, time: number) {
    const e = this.e;
    for (const h of this.handles) if (h.thing) h.shape.position.copy(e.things.get(h.thing)!.group.position).add(h.offset!);
    const show = (this.ring.material as THREE.ShaderMaterial).uniforms.uShow;
    show.value += ((this.spot && !e.guest.walking && !e.flood.running ? 1 : 0) - show.value) * (1 - Math.exp(-10 * dt));
    if (this.spot) this.ring.position.set(this.spot.x, 0.012, this.spot.z);
    this.ring.visible = show.value > 0.01;

    const move = (name: string, f: (g: THREE.Group) => void) => {
      const t = e.things.get(name);
      if (t) f(t.group);
    };
    if (this.lit && !e.on && e.guest.isResting(STATIONS.bed)) e.onSay(STARS);
    this.lit = e.on;
    // levers
    const lean = e.on ? 0.42 : -0.42;
    move("switch_a", (g) => (g.rotation.z += (lean - g.rotation.z) * (1 - Math.exp(-26 * dt))));
    move("switch_b", (g) => (g.rotation.x += (lean - g.rotation.x) * (1 - Math.exp(-26 * dt))));
    // a present that has just been shaken; the water moves them too, so only add to it
    for (const [name, at] of this.wobble) {
      const s = time - at;
      if (s > 1.4) this.wobble.delete(name);
      const k = Math.exp(-s * 4) * Math.sin(s * 34);
      if (name.startsWith("gift")) move(name, (g) => (g.rotation.z += 0.16 * k));
      else if (name === "bell") move(name, (g) => (g.rotation.z = s > 1.4 ? 0 : 0.05 * k));
    }
    move("cat", (g) => g.scale.set(1, 1 + 0.018 * Math.sin(time * 1.35), 1 + 0.006 * Math.sin(time * 1.35)));
    const q = time - this.squeeze;
    move("duck", (g) => {
      const flat = q < 1 ? Math.exp(-q * 6) * Math.cos(q * 24) : 0;
      g.scale.set(1 + 0.16 * flat, 1 - 0.3 * flat, 1 + 0.16 * flat);
    });
    // the record; the needle rides on it
    this.spin += ((this.playing ? 3.4 : 0) - this.spin) * (1 - Math.exp(-1.6 * dt));
    move("disc", (g) => (g.rotation.y -= this.spin * dt));
    // the lift: a needle that goes up, thinks about it, and comes back
    const l = time - this.lift.from;
    const climb = l < 7 ? smooth(0.4, 6.5, l) : l < 9 ? 1 : 1 - smooth(9, 15.5, l);
    // sixty metres are enough to be out of sight
    e.shaft.car.value = 60 * climb;
    move("needle", (g) => (g.rotation.z = e.dial(climb) + 0.012 * Math.sin(time * 2.3) * (climb > 0 && climb < 1 ? 3 : 1)));
    // the gauge
    const p = time - this.tapped;
    move("hand", (g) => (g.rotation.z = 1.766 + (p < 1.5 ? 0.12 * Math.exp(-p * 3) * Math.sin(p * 40) : 0) + 0.004 * Math.sin(time * 1.7)));
    // the fire
    const v = time - this.turned;
    e.roar = v < 6 ? smooth(0, 0.5, v) * smooth(6, 2.5, v) : 0;
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
