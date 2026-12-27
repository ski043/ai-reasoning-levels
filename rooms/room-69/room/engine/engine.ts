/** Runs the room: loads it, moves it, draws it. */
import type { DeskPage, Front } from "../front";
import { Sound } from "../sound/sound";
import { load } from "./assets";
import { Dive } from "./dive";
import { Doll } from "./doll";
import { Effects, type Weather } from "./effects";
import { Finish } from "./finish";
import { Canvas, begin } from "./gl";
import { pointedAt } from "./ground";
import { Past } from "./past";
import { drawPrints, signRegister, type Entry } from "./prints";
import { Quality } from "./quality";
import { SPOTS, pick, placeGiant, readRegister, type Spot } from "./spots";
import { DOME, LARGER, Matrix4, Quaternion, SCALE, Vector3, approach, clamp, mix, smooth } from "./space";
import { Stage, type Eye, type Mood } from "./stage";
import { STORY, Storm, type Cue } from "./storm";
import { Things } from "./things";
import { Visitor } from "./visitor";

type Place = { x: number; z: number; yaw: number; pitch: number };

const LATE = [0.62, 1.4]; // seconds that the world outside, and the one outside that, are behind
const GRIP = [new Vector3(0.252, 0.905, 1.262), new Vector3(-0.252, 0.905, 1.262)]; // left and right wrist at the globe
const START = -300; // five minutes to midnight
const HEAD = 0.25; // metres: whoever is this close to the eyes of the visitor is within their head
const TITLE = 36, WIDE = 68; // angles of view
const MOVES = new Set(["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"]);
const CLOCK = new Vector3(0, 2.55, -2.9), GRAMOPHONE = new Vector3(-3.2, 1, 2.28), HEARTH = new Vector3(-3.6, 0.4, -0.6), DOORS = new Vector3(0, 1.1, 3.2);

export class Engine {
  readonly gl: WebGL2RenderingContext;
  readonly sound = new Sound();
  readonly mood: Mood = { time: 0, lamp: 1, stars: 0, fire: 1, flash: [0, 0, 0], cool: 1 };
  readonly storm = new Storm((cue, at) => this.cue(cue, at));
  stage!: Stage;
  visitor!: Visitor;
  things!: Things;
  lampOn: boolean;
  private effects!: Effects;
  private finish!: Finish;
  private past!: Past;
  private target: Canvas | null = null;
  private readonly weather: Weather = { fall: 0, swirl: 0, pace: [0, 0], storm: 0 };
  private readonly plans: { time: number; act: () => void }[] = [];
  private journey: Dive | null = null;
  private diveEye: Eye | null = null;
  private time = 0;
  private before = 0;
  private frame = 0;
  private flicker = 1;
  private stirred = 0;
  private jolt = 0;
  private painted = 0;
  private exposure = 1.7;
  private lid = 0; // how far the eyes are closed, 0 to 1
  private lampBefore = true;
  private wish: { spot: Spot; does: string } | null = null; // what the visitor will do as soon as their hands are free
  private entry: Entry | null = null;
  private second = 0; // the last one the clock has ticked
  private left = 0; // the title stands on the left, so the globe moves to the right
  private readonly quality: Quality;
  private readonly pointer = { x: 0, y: 0, inside: false };
  private readonly hand = { holds: false, x: 0, y: 0, speedX: 0, speedY: 0 };
  gone = false;
  private readonly learnt = { looked: 0, walked: false };
  private readonly travelled = { in: false, out: false };
  /** Less shaking for people who asked their computer for less movement. */
  private readonly steadiness = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.25 : 1;

  constructor(readonly canvas: HTMLCanvasElement, private readonly front: Front) {
    const gl = begin(canvas);
    gl.getExtension("EXT_color_buffer_float");
    gl.getExtension("EXT_color_buffer_half_float");
    this.gl = gl;
    this.quality = new Quality(gl);
    this.lampOn = front.state.lampOn;
    this.mood.lamp = this.lampOn ? 1 : 0;
    this.sound.muted = front.state.muted;
  }

  // --- what the page is told --------------------------------------------------------

  get shown() {
    return this.front.state;
  }
  say(text: string) {
    this.front.say(text);
  }
  openDesk(page: DeskPage) {
    this.front.openDesk(page);
  }
  after(seconds: number, act: () => void) {
    this.plans.push({ time: this.time + seconds, act });
  }

  // --- life -------------------------------------------------------------------------

  /** Loads everything. With a place to go on from, the title is left out. */
  async prepare(resume?: Place) {
    const weak = this.quality.weak;
    const [assets, prints] = await Promise.all([load(this.gl, weak ? 0.5 : 1, (progress) => this.gone || this.front.show({ progress })), drawPrints(this.gl)]);
    if (this.gone) return;
    this.stage = new Stage(this.gl, assets, prints, weak);
    if (this.entry) signRegister(this.gl, prints, this.entry);
    this.effects = new Effects(this.gl, this.stage, assets);
    this.finish = new Finish(this.gl);
    this.things = new Things(this.stage.skeleton);
    this.things.switched = this.lampOn ? 1 : 0;
    this.visitor = new Visitor(new Doll(this.stage.skeleton));
    this.visitor.onStep = (outside) => this.sound.play(outside ? "step outside" : "step");
    this.past = new Past(this.stage.skeleton.data.length);
    if (resume) {
      Object.assign(this.visitor.at, { x: resume.x, z: resume.z });
      Object.assign(this.visitor, { yaw: resume.yaw, pitch: resume.pitch });
      this.front.show({ phase: "room" });
      if (navigator.userActivation?.hasBeenActive) this.sound.wake();
    } else {
      this.visitor.wide = this.visitor.eye.fov = TITLE;
      this.left = 1;
      this.front.show({ phase: "title" });
    }
    this.start();
  }

  /** Where the visitor is, for a new engine that takes over from this one. */
  get place(): Place | undefined {
    if (!this.shown.entered || !this.visitor) return undefined;
    return { ...this.visitor.at, yaw: this.visitor.yaw, pitch: this.visitor.pitch };
  }

  private start() {
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop);
      const took = (now - this.before) / 1000;
      this.before = now;
      if (took <= 0 || !this.canvas.clientWidth || !this.canvas.clientHeight) return; // hidden, for example in a closed frame
      this.quality.frame(took);
      // a slow computer shows fewer pictures, but time passes as fast as everywhere
      for (let left = Math.min(took, 0.5); left > 0.0001; left -= 0.05) this.advance(Math.min(left, 0.05));
      this.draw();
    };
    this.before = performance.now();
    this.frame = requestAnimationFrame(loop);
  }

  stop() {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    this.sound.stop();
  }

  enter() {
    this.sound.wake();
    if (this.shown.phase === "title") this.dive(true);
  }

  // --- what one can do ----------------------------------------------------------------

  switchLamps(on = !this.lampOn) {
    this.lampOn = on;
    this.things.switched = on ? 1 : 0;
    this.sound.play("switch");
    this.painted = 0;
    this.front.show({ lampOn: on });
  }

  /** Into the little globe, or out into the larger world. The way ends exactly where it began, so nobody may move meanwhile. */
  dive(inwards: boolean) {
    if (this.journey || this.storm.holding) return;
    const { visitor } = this;
    if (visitor.settled) this.leave(inwards);
    else visitor.go(visitor.at, null, () => this.leave(inwards));
  }

  private leave(inwards: boolean) {
    const { visitor } = this;
    visitor.freeze();
    const title = this.shown.phase === "title";
    visitor.wide = WIDE;
    this.journey = new Dive({ ...visitor.eye, position: visitor.eye.position.clone(), turn: visitor.eye.turn.clone() }, [title ? TITLE : WIDE, WIDE], inwards);
    this.front.show({ phase: "diving", entered: true, hover: null, note: null, guide: false });
    this.sound.play(inwards ? "dive" : "rise");
  }

  /** Writes the visitor into the guest register on the desk. */
  sign(entry: Entry | null) {
    if (JSON.stringify(entry) === JSON.stringify(this.entry)) return;
    this.entry = entry;
    if (this.stage) signRegister(this.gl, this.stage.prints, entry);
  }

  playRecord() {
    this.things.playing = !this.things.playing;
    this.sound.play("needle", { at: GRAMOPHONE });
  }

  stirFire() {
    this.stirred = 1;
    this.sound.play("embers", { at: HEARTH });
  }

  wave(outwards?: boolean) {
    this.visitor.greet(outwards);
  }

  /** What a click on a thing would do right now. */
  private does(spot: Spot) {
    return typeof spot.does === "string" ? spot.does : spot.does(this);
  }

  /** Walks to a thing and does what a click on it would do. */
  visit(id: string) {
    const spot = SPOTS.find((one) => one.id === id);
    if (!spot || this.shown.phase !== "room") return;
    this.front.show({ guide: false, note: null });
    if (!this.storm.holding) return spot.act(this);
    this.wish = { spot, does: this.does(spot) };
    this.say("One moment. Both your hands are holding the globe.");
  }

  /** Goes to the desk, where the visitor's own name stands in the register. */
  readRegister() {
    if (this.shown.phase !== "room" || this.storm.holding) return;
    this.front.show({ note: null });
    readRegister(this);
  }

  silence(muted = !this.shown.muted) {
    this.sound.wake();
    this.sound.muted = muted;
    this.front.show({ muted });
  }

  private cue(cue: Cue, at?: [number, number, number]) {
    const where = at && new Vector3(...at);
    if (cue === "press") {
      this.sound.play("button", { at: new Vector3(0, 0.8, 1.13) });
      this.visitor.stop();
      this.visitor.locked = true;
      this.front.show({ hover: null, note: null, surprise: true });
      this.lampBefore = this.lampOn;
    } else if (cue === "grip") {
      this.jolt = 0.5;
      this.sound.play("grip");
    } else if (cue === "lift") {
      this.visitor.face({ yaw: Math.PI, pitch: -0.12 });
      this.sound.play("lift");
    } else if (cue === "swing") this.sound.play("swing");
    else if (cue === "land") {
      this.jolt = 1.6;
      this.sound.play("land");
    } else if (cue === "dark") {
      if (this.lampOn) this.switchLamps(false);
    } else if (cue === "tick") this.sound.play("tick", { loud: 1 });
    else if (cue === "midnight") {
      this.sound.play("midnight");
      this.sound.sing(true);
      this.front.say("Happy New Year, on all floors.", this.visitor.outside ? undefined : { label: "Out to the balcony", act: () => this.visit("balcony") });
    } else if (cue === "stroke") this.sound.play("stroke");
    else if (cue === "launch") this.sound.play("launch", { at: where });
    else if (cue === "burst") this.sound.play("burst", { at: where });
    else if (cue === "wind back") {
      this.sound.play("wind back");
      this.sound.sing(false);
      if (this.lampBefore && !this.lampOn) this.switchLamps(true);
    } else if (cue === "over") {
      this.front.show({ surprise: false });
      this.say("Five to twelve again. The button has come back up.");
    }
  }

  // --- pointing -----------------------------------------------------------------------

  private ray(x: number, y: number) {
    const { eye } = this.visitor;
    const h = Math.tan((eye.fov * Math.PI) / 360);
    return new Vector3((x * 2 - 1 - this.stage.shift) * h * eye.aspect, (1 - y * 2) * h, -1).normalize().applyQuaternion(eye.turn);
  }

  /** What lies under the pointer; x and y run from 0 to 1. */
  under(x: number, y: number): Spot | null {
    const { visitor } = this;
    placeGiant(visitor.eye.position);
    const ray = this.ray(x, y);
    const found = pick(visitor.eye.position, ray, visitor.outside);
    if (!found) return null;
    if (found.spot.id === "giant" && !this.showsGiant(ray)) return null;
    return found.spot;
  }

  /** The giant can only be seen through the windows, unless one stands outside. */
  private showsGiant(ray: Vector3) {
    const { position } = this.visitor.eye;
    if (this.visitor.outside) return ray.z > 0;
    const t = (3 - position.z) / ray.z, x = position.x + ray.x * t, y = position.y + ray.y * t;
    const roof = ray.z > 0 && Math.abs(position.x + ray.x * 3) < 3.3 && y > 2.5;
    return roof || (t > 0 && Math.abs(x) < 3.3 && y > 0.5 && y < 2.5);
  }

  point(x: number, y: number, inside: boolean) {
    Object.assign(this.pointer, { x, y, inside });
    if (inside && this.shown.keyboard) this.front.show({ keyboard: false });
  }

  /** Radians for every pixel the hand moves. */
  private get grasp() {
    return (WIDE * Math.PI) / 180 / Math.max(1, this.canvas.clientHeight);
  }

  /** The room is taken hold of, or let go. */
  grab(holds: boolean) {
    const { hand, grasp } = this;
    if (this.shown.phase === "room") this.visitor.fling(hand.speedX * grasp, hand.speedY * grasp);
    Object.assign(hand, { holds, x: 0, y: 0, speedX: 0, speedY: 0 });
  }

  /** The room is turned by so many pixels. */
  turn(dx: number, dy: number) {
    this.hand.x += dx;
    this.hand.y += dy;
  }

  zoom(by: number) {
    if (this.shown.phase === "room") this.visitor.zoom = clamp(this.visitor.zoom + by);
  }

  /** A key goes down; `onRoom` is false if a button of the page has it. Returns whether it meant something. */
  press(key: string, onRoom: boolean) {
    const { visitor, shown } = this;
    const go = key === "enter" || key === " ";
    if (shown.phase === "title" && onRoom && go) return this.enter(), true;
    if (shown.phase !== "room") return false;
    if (key === "shift") return visitor.keys.add(key), false;
    if (MOVES.has(key)) {
      visitor.keys.add(key);
      if (key === "q" || key === "e" || key.endsWith("left") || key.endsWith("right")) this.learnt.looked = Infinity;
      else this.learnt.walked = true;
      if (!shown.keyboard) this.front.show({ keyboard: true });
    } else if (go && onRoom) {
      this.front.show({ keyboard: true });
      this.click(0.5, 0.5);
    } else if (key === "escape") {
      if (shown.guide) this.front.show({ guide: false });
      else visitor.stand();
    } else if (key === "h") this.wave();
    else if (key === "m") this.silence();
    else if (key === "b") this.openDesk("book");
    else if (key === "g" || key === "?") this.front.show({ guide: !shown.guide });
    else return false;
    return true;
  }

  release(key?: string) {
    if (key === undefined) this.visitor?.keys.clear();
    else this.visitor?.keys.delete(key);
  }

  click(x: number, y: number) {
    const { visitor, shown } = this;
    if (shown.guide) this.front.show({ guide: false });
    if (shown.phase === "title") return this.under(x, y)?.id === "globe" ? this.enter() : undefined;
    if (shown.phase !== "room" || this.storm.holding) return;
    const spot = this.under(x, y);
    if (shown.note && !shown.note.offer) this.front.show({ note: null });
    if (spot) return spot.act(this);
    if (visitor.posture !== "standing") return visitor.stand();
    const place = pointedAt(visitor.eye.position, this.ray(x, y));
    if (!place) return;
    visitor.go(place);
    this.learnt.walked = true;
  }

  private hover() {
    const { shown, visitor } = this;
    const { x, y, inside } = shown.keyboard ? { x: 0.5, y: 0.5, inside: true } : this.pointer;
    const free = (shown.phase === "room" || shown.phase === "title") && !this.storm.holding && !shown.desk && inside && !this.hand.holds && !visitor.walking;
    let spot = free ? this.under(x, y) : null;
    if (shown.phase === "title" && spot?.id !== "globe") spot = null;
    const does = spot && this.does(spot);
    if (spot?.name !== shown.hover?.name || does !== (shown.hover?.does ?? null)) this.front.show({ hover: spot ? { name: spot.name, does: does! } : null });
  }

  /** Turning by hand. */
  private follow(dt: number) {
    const { hand, grasp } = this;
    if (hand.holds && this.shown.phase === "room") {
      hand.speedX = approach(hand.speedX, hand.x / dt, 18, dt);
      hand.speedY = approach(hand.speedY, hand.y / dt, 18, dt);
      if (hand.x || hand.y) this.visitor.look(hand.x * grasp, hand.y * grasp);
      this.learnt.looked += Math.hypot(hand.x, hand.y);
    }
    hand.x = hand.y = 0;
    if (!this.shown.knowsHow && this.learnt.walked && this.learnt.looked > 150) this.front.show({ knowsHow: true });
  }

  // --- one moment ----------------------------------------------------------------------

  private advance(dt: number) {
    const { mood, storm, things, visitor, weather } = this;
    this.time += dt;
    mood.time = this.time;
    for (let k = this.plans.length - 1; k >= 0; k--) if (this.plans[k].time <= this.time) this.plans.splice(k, 1)[0].act();

    this.follow(dt);
    storm.update(dt);
    things.clock += dt;
    if (things.clock > -8 && !storm.running) things.clock = START;
    things.clock = storm.clock(things.clock) ?? (things.clock > 0 ? START : things.clock);

    // light
    this.flicker = approach(this.flicker, 1, 3, dt);
    const shaking = storm.force * (0.80 + 0.20 * Math.sin(this.time * 31) * Math.sin(this.time * 17.3));
    mood.lamp = approach(mood.lamp, this.lampOn ? 1 - 0.35 * shaking : 0, this.lampOn ? 16 : 11, dt);
    mood.stars = approach(mood.stars, 1 - mood.lamp, 1.3, dt);
    this.stirred = Math.max(0, this.stirred - dt * 0.35);
    mood.fire = 0.92 + 0.13 * Math.sin(this.time * 7.1) * Math.sin(this.time * 4.3 + 1) + 0.09 * Math.sin(this.time * 13.7) + 0.9 * this.stirred;
    for (let c = 0; c < 3; c++) mood.flash[c] = storm.flash[c];

    // weather
    weather.storm = approach(weather.storm, storm.snow, storm.snow > weather.storm ? 2.5 : 0.8, dt);
    weather.pace = [0.045 + 0.05 * weather.storm, 0.05 + 1.7 * weather.storm ** 1.5];
    weather.fall += dt * weather.pace[0];
    weather.swirl += dt * weather.pace[1];

    // doors open for whoever comes near and wants to pass
    const { x, z } = visitor.at;
    const near = Math.hypot(x, z - 3.15), wants = visitor.goal ? visitor.goal.z > 3.2 !== z > 3.2 : Math.abs(x) < 1.0 && near < 0.95;
    const flying = this.journey?.inside ? this.diveEye?.position.z ?? 0 : 0;
    const open = (near < 1.5 && wants) || near < 0.75 || (things.doorsOpen && near < 1.7) || (flying > 1.9 && flying < 8.6);
    if (open !== things.doorsOpen) {
      things.doorsOpen = open;
      this.sound.play(open ? "door opens" : "door closes", { at: DOORS });
    }

    things.update(this.time, dt, storm);

    // the globe, held by both hands
    const held = new Matrix4().multiplyMatrices(storm.globe, LARGER);
    const [left, right] = GRIP.map((p) => p.clone().applyMatrix4(held));
    this.jolt = approach(this.jolt, 0, 5, dt);
    // the visitor stands in a globe that is shaken as well; when it is lifted, the floor presses against their feet
    const shake = (storm.force + this.jolt) * this.steadiness;
    const press = smooth(STORY.lift, STORY.lift + 0.3, storm.age) * (1 - smooth(STORY.lift + 0.3, STORY.lift + 1.2, storm.age));
    const sway = {
      at: new Vector3(Math.sin(this.time * 11.3) * 0.022 * shake, Math.sin(this.time * 13.1 + 1) * 0.018 * shake - 0.06 * press, Math.sin(this.time * 9.7) * 0.016 * shake),
      roll: 0.046 * shake * Math.sin(this.time * 8.3),
    };
    if (!this.journey && !storm.holding) visitor.locked = false;
    if (this.wish && !storm.holding) {
      const { spot, does } = this.wish;
      this.wish = null;
      if (does === this.does(spot)) this.visit(spot.id); // the lamps, for example, may have gone out by themselves
    }
    visitor.update(dt, this.time, things.doors, sway, storm.grip > 0 ? { grip: storm.grip, left, right, turn: new Quaternion().setFromRotationMatrix(held) } : null);
    if (visitor.posture !== this.shown.posture) this.front.show({ posture: visitor.posture });

    // on the way into another world, or out of it
    this.diveEye = null;
    this.left = approach(this.left, this.shown.phase === "title" ? 1 : 0, 2.2, dt);
    if (this.journey) {
      const { eye, done } = this.journey.update(dt);
      this.diveEye = eye;
      if (done) {
        const { inwards } = this.journey;
        this.journey = null;
        this.diveEye = null;
        visitor.locked = false;
        visitor.eye.fov = WIDE;
        this.front.show({ phase: "room" });
        this.arrive(inwards);
      }
    }
    // whoever slips into their own head closes their eyes for a moment, and opens them slowly inside
    const apart = this.journey?.inside && this.diveEye ? this.diveEye.position.distanceTo(visitor.eye.position) : 0;
    const lid = smooth(0.62, 0.32, apart) * smooth(0.01, 0.18, apart);
    this.lid = lid > this.lid ? lid : approach(this.lid, lid, 7, dt);

    // sound
    const second = Math.floor(things.clock);
    if (second !== this.second && !storm.running) this.sound.play("tick", { at: CLOCK, loud: 0.35 });
    this.second = second;
    const ears = this.diveEye ?? visitor.eye;
    this.sound.update(dt, { eye: ears.position, turn: ears.turn, doors: things.doors, storm: storm.force, fire: mood.fire - 0.9 + this.stirred, dive: this.journey?.progress ?? 0, playing: things.playing });

    const dark = 1 - mood.lamp;
    this.exposure = approach(this.exposure, mix(1.55, 2.5, dark), 1.4, dt);
    this.past.remember(this.time, mood, this.stage.skeleton.data, storm.globe);
    this.hover();
  }

  /** The first time in a new world needs a word of explanation. */
  private arrive(inwards: boolean) {
    const { visitor, travelled } = this;
    if (inwards) visitor.face({ yaw: visitor.yaw, pitch: 0.16 }, 2);
    if (travelled[inwards ? "in" : "out"]) return;
    travelled[inwards ? "in" : "out"] = true;
    this.after(inwards ? 1.6 : 0.6, () => {
      if (this.shown.surprise) return;
      if (inwards) this.front.say("That face up there is yours, a moment late. Go on, wave.", { label: "Wave", act: () => this.wave(true) });
      else this.say("Now you are the large one. Until you look out of the window.");
    });
  }

  // --- one picture ----------------------------------------------------------------------

  draw() {
    const { gl, canvas, stage, effects, mood, storm, weather } = this;
    const { samples } = this.quality, sharpness = this.quality.sharpness(canvas.clientWidth, canvas.clientHeight);
    const width = Math.max(2, Math.round(canvas.clientWidth * sharpness)), height = Math.max(2, Math.round(canvas.clientHeight * sharpness));
    if (!this.target || this.target.width !== width || this.target.height !== height || this.target.samples !== samples) {
      canvas.width = width;
      canvas.height = height;
      this.target?.dispose();
      this.target = new Canvas(gl, width, height, samples, true);
      this.finish.resize(width, height);
    }
    if (this.painted < 12) stage.reflect(this.painted++, mood);

    const eye = this.diveEye ?? this.visitor.eye;
    eye.aspect = this.visitor.eye.aspect = width / height;
    const now = { mood, bones: stage.skeleton.data };
    const outside = this.past.at(this.time - LATE[0]) ?? { ...now, globe: storm.globe }, beyond = this.past.at(this.time - LATE[1]) ?? outside;
    stage.levels.forEach((level) => (level.moment = level.step < 1 ? now : level.step === 1 ? outside : beyond));
    stage.nests[0].copy(storm.globe);
    stage.nests[1].copy(storm.globe);
    stage.nests[2].copy(outside.globe).invert();
    stage.nests[3].copy(beyond.globe).invert();
    stage.looseness = storm.running ? 3 : 0.4;
    effects.pixels = height / (2 * Math.tan((eye.fov * Math.PI) / 360));
    Object.assign(effects, { width, height });
    stage.shift = this.left * 0.36 * clamp((width / height - 0.9) / 0.6);

    const [home, giant, giants, toy, speck] = [0, 1, 2, -1, -2].map((step) => stage.level(step));
    const small = Math.min(eye.size, 1);
    const indoors = stage.indoors(eye.position), under = eye.position.distanceTo(DOME.center) < DOME.radius;
    this.target.begin();
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0.004, 0.006, 0.016, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // everything beyond the windows
    stage.aim(eye, 1.2, 4000);
    const whole: [number, number, number, number] = [0, 0, width, height];
    // close to the glass there is no telling where the frame of the window is
    const area = !indoors || eye.position.z > 2.7 ? whole : stage.windowArea(home, width, height);
    if (area) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...area);
      const panes = !this.quality.weak && stage.windowArea(giant, width, height);
      if (panes) {
        stage.aim(eye, 80, 60000);
        stage.ready();
        stage.solids(giants, { zones: stage.isInside, toy: true, doll: "whole" });
        gl.clear(gl.DEPTH_BUFFER_BIT);
        stage.aim(eye, 1.2, 4000);
      }
      stage.ready();
      stage.solids(giant, { zones: stage.isInside, fine: !indoors, doll: "whole" });
      if (panes) stage.solids(giant, { zones: (zone) => !stage.isInside(zone) && zone !== "base", fine: false });
      effects.fires(giant);
      if (panes) {
        effects.fireworks(giant, storm.bursts);
        effects.glass(giant, "room");
      }
      effects.confetti(giant, storm.confetti - LATE[0]);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      stage.aim(eye, 0.02 * small, 70);
      if (under) effects.dome(home, true);
      stage.ready();
      stage.solids(home, { zones: (zone) => !stage.isInside(zone) && (zone !== "base" || !indoors) });
      gl.disable(gl.SCISSOR_TEST);
    }

    // the room itself, and the little one on its table
    stage.aim(eye, 0.02 * small, 70);
    stage.ready();
    const apart = eye.position.distanceTo(this.visitor.eye.position), { arms } = this.visitor;
    stage.solids(home, { zones: stage.isInside, doll: apart > HEAD ? "whole" : arms ? "arms" : "none", away: arms });
    const far = toy.eye.distanceTo(DOME.center);
    const inside = stage.sees(home, 0, 0.9, 1.35, 0.6);
    if (inside) {
      stage.solids(toy, { toy: far > 26, doll: "whole" });
      if (far < 24) stage.solids(speck, { toy: true, doll: "none" });
    }
    effects.confetti(home, storm.confetti);
    effects.fires(home);
    if (indoors && area) {
      effects.glass(home, "outside");
      effects.snow(home, weather);
      effects.fireworks(home, storm.bursts);
      effects.smoke(home);
      effects.glass(home, "room");
    }
    if (inside) {
      effects.fires(toy);
      effects.confetti(toy, storm.confetti);
      effects.glass(toy, "room");
      if (far < 24 && far > 9.5) effects.dome(speck, false);
      effects.smoke(toy);
      effects.snow(toy, weather, far > 60 ? 0.6 : 1);
      effects.fireworks(toy, storm.bursts);
      if (far > DOME.radius) effects.dome(toy, false);
    }
    effects.glass(home, "props");
    if (!indoors) {
      effects.glass(home, "outside");
      effects.glass(home, "room");
      effects.glass(home, "balcony");
      effects.smoke(home);
      effects.snow(home, weather);
      effects.fireworks(home, storm.bursts);
    }
    this.target.finish();
    const speed = this.journey ? Math.sin(this.journey.progress * Math.PI) : 0;
    this.finish.run(this.target, width, height, { exposure: this.exposure, time: this.time, lid: this.lid, warp: -0.22 * speed ** 2 });
  }
}

export { SPOTS, SCALE };
