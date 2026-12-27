// The sound of Suite 365. Everything is synthesised here with the Web Audio
// API: no samples, no files.

import type * as THREE from 'three';
import type { BurstType } from '../types';
import type { AudioEngine, Surface } from '../types';
import { Ambience } from './ambience';
import { Bank, type SoundName } from './bank';
import { clamp, range, rng } from './dsp';
import { Mixer, PannerPool, filter, gain, stereoPan, type Vec3 } from './graph';
import { Band } from './instruments';
import { Anthem, Gramophone, Wonder } from './music';
import { Scheduler } from './scheduler';
import { gramophoneScore } from './score-gramophone';

/** Optional extras beyond AudioEngine, for tests and diagnostics. */
export interface AudioExtras {
  readonly context: BaseAudioContext | null;
  /** Final node before the destination; tap it to meter the mix. */
  readonly output: AudioNode | null;
  /** Lays out all music and ambience events up to this time (offline renders). */
  scheduleUntil(seconds: number): void;
  /** Buffers still waiting to be rendered in the background. */
  readonly pending: number;
  /** Ends the midnight anthem (the clock was wound back to before midnight). */
  stopAnthem(): void;
}

interface Rig {
  ctx: BaseAudioContext;
  mixer: Mixer;
  bank: Bank;
  band: Band;
  sched: Scheduler;
  ambience: Ambience;
  gramophone: Gramophone;
  anthem: Anthem;
  wonder: Wonder;
  street: PannerPool;
  near: PannerPool;
  steps: AudioNode[];
}

const SPEED_OF_SOUND = 343;

export interface AudioOptions {
  /** Pass false to leave wind, fire, city and clock silent (for metering single sounds). */
  ambience?: boolean;
}

export function createAudio(external?: BaseAudioContext, options: AudioOptions = {}): AudioEngine & AudioExtras {
  const offline = typeof OfflineAudioContext !== 'undefined' && external instanceof OfflineAudioContext;
  const rand = rng(31);
  const sources = {
    fire: { x: -4.85, y: 0.45, z: -0.5 },
    gramophone: { x: 2.6, y: 1.05, z: 3.55 },
    clock: { x: -4.5, y: 1.55, z: 3.6 },
  };
  const openness = { outside: 0, doors: 0, unwrap: 0 };
  const ear = { x: 0, y: 1.65, z: 3, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0 };
  let rig: Rig | null = null;
  let muted = false;
  let gramophoneOn = false;
  let wonderAsked = -1e9;
  let anthemAsked = -1e9;
  let resumeAsked = -1e9;
  let disposed = false;
  let started = false;
  let lastStep = -1;
  let stepSide = 1;
  let stepVariant = 0;
  let sparkleVariant = 0;
  let cheerVariant = 0;
  let lastCheer = -1e9;
  let lastConfetti = -1e9;
  let lastSparkle = -1e9;
  let lastWhale = -1e9;
  let bursts: number[] = [];
  let launches: number[] = [];

  const clock = () => performance.now();

  // ------------------------------------------------------------ set up

  const build = (ctx: BaseAudioContext): Rig => {
    const mixer = new Mixer(ctx);
    const bank = new Bank(ctx);
    const band = new Band(ctx, bank);
    const sched = new Scheduler(ctx, !offline);
    const stage = { band, mixer, sched };
    const ambience = new Ambience(band, mixer, sched, offline);
    const gramophone = new Gramophone(stage);
    const anthem: Anthem = new Anthem(stage, () => levels());
    const wonder: Wonder = new Wonder(stage, () => levels());
    const street = new PannerPool(ctx, 8, mixer.outdoorFx);
    const near = new PannerPool(ctx, 4, mixer.sfx);
    const steps = [stereoPan(ctx, -0.13, mixer.sfx), stereoPan(ctx, 0.13, mixer.sfx)];
    ambience.setPositions(sources.fire, sources.clock);
    gramophone.setPosition(sources.gramophone);
    mixer.setOpenness(openness, true);
    mixer.setMuted(muted, true);
    return { ctx, mixer, bank, band, sched, ambience, gramophone, anthem, wonder, street, near, steps };
  };

  /** Who gives way to whom. */
  const levels = () => {
    if (!rig) return;
    const { gramophone, anthem, wonder } = rig;
    gramophone.setLevel((anthem.playing ? 0 : 1) * (wonder.playing ? 0.07 : 1), anthem.playing || wonder.playing ? 2 : 5);
    anthem.setLevel(wonder.playing ? 0.18 : 1);
  };

  const begin = () => {
    const r = rig;
    if (!r || started || disposed) return;
    started = true;
    if (options.ambience !== false) r.ambience.start(offline ? 0 : 2.5);
    if (gramophoneOn) r.gramophone.start();
    if (clock() - wonderAsked < 2000) {
      r.wonder.start();
      levels();
    }
    if (clock() - anthemAsked < 2000) {
      r.anthem.start();
      r.ambience.party(90);
      levels();
    }
    if (!offline) prepare(r.bank);
  };

  /** Render the rest of the sounds in idle slices, likeliest first. */
  const prepare = (bank: Bank) => {
    const list: [SoundName, number?][] = [['switch'], ['needleDrop']];
    for (let i = 0; i < 6; i++) list.push(['footWood', i], ['footRug', i], ['footSnow', i]);
    list.push(['creakOpen'], ['rush'], ['creakClose'], ['cork'], ['fizz'], ['button'], ['poke'], ['stamp']);
    for (let i = 0; i < 4; i++) list.push(['boom', i]);
    for (let i = 0; i < 3; i++) list.push(['rocket', i], ['crackle', i], ['sparkle', i], ['horn', i]);
    list.push(['sizzle'], ['vinyl'], ['needleLift'], ['cheer', 0], ['cheer', 1], ['unwrap'], ['whale'], ['spout'], ['rewrap']);
    list.push(['confetti'], ['bell'], ['crowdBells'], ['cymbal', 0], ['cymbal', 1]);
    for (let n = 10; n >= 1; n--) list.push(['tick', n]);
    // every note the record will ask for
    const seen = new Set<string>();
    for (const e of gramophoneScore().events) {
      if (e.part !== 'piano' && e.part !== 'bass' && e.part !== 'vibe') continue;
      const key = `${e.part}${e.midi}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push([e.part, e.midi]);
      }
    }
    bank.prepare(list);
  };

  /** The rig, but only when something scheduled now would really be heard now. */
  const ready = (): Rig | null => {
    if (!rig || disposed || muted) return null;
    if (offline) return rig;
    const state = (rig.ctx as AudioContext).state;
    // the very click that unlocks audio may also want to make a sound
    return state === 'running' || clock() - resumeAsked < 250 ? rig : null;
  };

  const now = (r: Rig) => r.ctx.currentTime + 0.004;

  interface Shot {
    level: number;
    to?: AudioNode;
    at?: number;
    rate?: number;
    room?: number;
    hall?: number;
    lowpass?: number;
  }

  /** One buffer, one fader, optional filter and reverb sends. */
  const shoot = (r: Rig, buffer: AudioBuffer, o: Shot): void => {
    const { ctx, mixer } = r;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (o.rate) src.playbackRate.value = o.rate;
    const g = gain(ctx, o.level, o.lowpass ? null : (o.to ?? mixer.sfx));
    const nodes: AudioNode[] = [src, g];
    if (o.lowpass) {
      const f = filter(ctx, 'lowpass', o.lowpass, 0.6, o.to ?? mixer.sfx);
      g.connect(f);
      nodes.push(f);
    }
    for (const [amount, bus] of [[o.room, mixer.room], [o.hall, mixer.hall]] as const) {
      if (!amount) continue;
      const send = gain(ctx, amount, bus);
      g.connect(send);
      nodes.push(send);
    }
    src.connect(g);
    src.start(o.at ?? now(r));
    src.onended = () => {
      // let filter tails finish before unhooking
      setTimeout(() => {
        for (const n of nodes) n.disconnect();
      }, 80);
    };
  };

  const distance = (p: Vec3) => Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z);
  /** Sound arrives after the light, but never so late that it feels unrelated. */
  const travel = (d: number) => Math.min(1.2, d / SPEED_OF_SOUND);
  const nearGain = (d: number) => clamp(2.6 / (1.4 + d * 0.45), 0.3, 1.1);

  const launchAt = (position: THREE.Vector3) => {
    const r = ready();
    if (!r) return;
    const t = now(r);
    launches = launches.filter((end) => end > t);
    if (launches.length >= 6) return;
    launches.push(t + 1.5);
    const d = distance(position);
    const at = t + travel(d);
    const buffer = r.bank.get('rocket', Math.floor(rand() * 3));
    const level = 0.15 * clamp(Math.pow(170 / Math.max(d, 60), 0.55), 0.3, 1.2);
    shoot(r, buffer, {
      level,
      at,
      rate: range(rand, 0.86, 1.14),
      to: r.street.at(position, at, 1.6),
      lowpass: clamp((15000 * 90) / Math.max(d, 1), 2200, 15000),
    });
  };

  const burstAt = (position: THREE.Vector3, size: number, type: BurstType) => {
    const r = ready();
    if (!r) return;
    const t = now(r);
    bursts = bursts.filter((end) => end > t);
    const active = bursts.length;
    if (active >= 20) return;
    const d = distance(position);
    const at = t + travel(d);
    bursts.push(at + 1.6);
    const s = clamp((size || 30) / 40, 0.35, 2);
    const far = clamp(Math.pow(170 / Math.max(d, 60), 0.55), 0.3, 1.25);
    // a sky full of shells should swell, not flatten the whole mix
    const crowding = 1 / Math.sqrt(1 + Math.max(0, active - 2) * 0.3);
    const level = 0.42 * far * (0.55 + 0.45 * Math.min(1.5, s)) * crowding;
    const lowpass = clamp((16000 * 90) / Math.max(d, 1), 1900, 16000);
    const rate = clamp(1.27 - 0.27 * s, 0.76, 1.22) * range(rand, 0.93, 1.07);
    const to = r.street.at(position, at, 2.2);
    const play = (name: SoundName, arg: number, gainMul: number, delay: number, speed = 1) =>
      shoot(r, r.bank.get(name, arg), { level: level * gainMul, at: at + delay, rate: speed, to, lowpass });

    const variant = { peony: 0, chrysanthemum: 1, willow: 1, ring: 2, palm: 3, crackle: 2, heart: 0 }[type] ?? 0;
    play('boom', variant, type === 'ring' ? 0.85 : 1, 0, type === 'willow' ? rate * 0.86 : type === 'ring' ? rate * 1.2 : rate);
    if (active > 10) return;
    if (type === 'crackle') play('crackle', Math.floor(rand() * 3), 2.1, 0.38, range(rand, 0.9, 1.1));
    else if (type === 'chrysanthemum') play('crackle', Math.floor(rand() * 3), 0.95, 0.85, range(rand, 1.05, 1.25));
    else if (type === 'willow') play('sizzle', 0, 1.5, 0.35, range(rand, 0.9, 1.05));
    else if (type === 'palm') play('crackle', 0, 1.3, 0.55, 0.82);
    else if (type === 'heart') play('sparkle', 1, 0.45, 0.22);
  };

  const listen = (camera: THREE.Camera, r: Rig) => {
    const e = camera.matrixWorld.elements;
    const fl = Math.hypot(e[8], e[9], e[10]) || 1;
    const ul = Math.hypot(e[4], e[5], e[6]) || 1;
    const moved = Math.abs(e[12] - ear.x) + Math.abs(e[13] - ear.y) + Math.abs(e[14] - ear.z);
    const turned = Math.abs(-e[8] / fl - ear.fx) + Math.abs(-e[9] / fl - ear.fy) + Math.abs(-e[10] / fl - ear.fz)
      + Math.abs(e[4] / ul - ear.ux) + Math.abs(e[5] / ul - ear.uy) + Math.abs(e[6] / ul - ear.uz);
    if (moved < 0.004 && turned < 0.004) return;
    ear.x = e[12];
    ear.y = e[13];
    ear.z = e[14];
    ear.fx = -e[8] / fl;
    ear.fy = -e[9] / fl;
    ear.fz = -e[10] / fl;
    ear.ux = e[4] / ul;
    ear.uy = e[5] / ul;
    ear.uz = e[6] / ul;
    place3(r.ctx.listener);
  };

  const place3 = (l: AudioListener) => {
    if (l.positionX) {
      l.positionX.value = ear.x;
      l.positionY.value = ear.y;
      l.positionZ.value = ear.z;
      l.forwardX.value = ear.fx;
      l.forwardY.value = ear.fy;
      l.forwardZ.value = ear.fz;
      l.upX.value = ear.ux;
      l.upY.value = ear.uy;
      l.upZ.value = ear.uz;
    } else {
      const old = l as unknown as {
        setPosition(x: number, y: number, z: number): void;
        setOrientation(x: number, y: number, z: number, ux: number, uy: number, uz: number): void;
      };
      old.setPosition(ear.x, ear.y, ear.z);
      old.setOrientation(ear.fx, ear.fy, ear.fz, ear.ux, ear.uy, ear.uz);
    }
  };

  // ------------------------------------------------------------ engine

  return {
    get context() {
      return rig?.ctx ?? null;
    },
    get output() {
      return rig?.mixer.output ?? null;
    },
    get pending() {
      return rig?.bank.pending ?? 0;
    },
    scheduleUntil(seconds: number) {
      rig?.sched.runTo(seconds);
    },

    resume(): Promise<void> {
      if (disposed) return Promise.resolve();
      try {
        if (!rig) {
          let ctx = external;
          if (!ctx) {
            if (typeof window === 'undefined') return Promise.resolve();
            const AC = window.AudioContext
              ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!AC) return Promise.resolve();
            ctx = new AC({ latencyHint: 'interactive' });
          }
          rig = build(ctx);
          place3(ctx.listener);
        }
        if (offline) {
          begin();
          return Promise.resolve();
        }
        const ctx = rig.ctx as AudioContext;
        if (ctx.state === 'running') {
          begin();
          return Promise.resolve();
        }
        resumeAsked = clock();
        // stays pending until a user gesture allows it; a later call also works
        return ctx.resume().then(begin, () => {});
      } catch (err) {
        console.warn('audio unavailable', err);
        return Promise.resolve();
      }
    },

    setMuted(value: boolean) {
      muted = value;
      rig?.mixer.setMuted(value);
    },

    setSources(p) {
      for (const k of ['fire', 'gramophone', 'clock'] as const) {
        sources[k].x = p[k].x;
        sources[k].y = p[k].y;
        sources[k].z = p[k].z;
      }
      rig?.ambience.setPositions(sources.fire, sources.clock);
      rig?.gramophone.setPosition(sources.gramophone);
    },

    update(camera, s) {
      openness.outside = s.outside;
      openness.doors = s.doors;
      openness.unwrap = s.unwrap;
      if (!rig || disposed) return;
      listen(camera, rig);
      rig.mixer.setOpenness(openness);
      rig.ambience.setUnwrap(s.unwrap);
    },

    playGramophone(on: boolean) {
      gramophoneOn = on;
      if (!rig || disposed || !started) return;
      if (on) {
        rig.gramophone.start();
        levels();
      } else rig.gramophone.stop();
    },

    playAnthem() {
      // music runs even while muted, so unmuting at midnight finds it playing
      if (!rig || disposed || !started) {
        anthemAsked = clock();
        return;
      }
      rig.anthem.start();
      rig.ambience.party(90);
      levels();
    },

    stopAnthem() {
      anthemAsked = -1e9;
      if (!rig || disposed || !started) return;
      rig.anthem.stop();
      rig.ambience.calm();
      levels();
    },

    playWonderTheme(on: boolean) {
      wonderAsked = on ? clock() : -1e9;
      if (!rig || disposed || !started) return;
      if (on) rig.wonder.start();
      else rig.wonder.stop();
      levels();
    },

    click() {
      const r = ready();
      if (r) shoot(r, r.bank.get('switch'), { level: 1.0, room: 0.16 });
    },

    doors(open: boolean) {
      const r = ready();
      if (!r) return;
      const t = now(r);
      shoot(r, r.bank.get(open ? 'creakOpen' : 'creakClose'), { level: open ? 0.42 : 0.5, room: 0.2, at: t });
      if (open) shoot(r, r.bank.get('rush'), { level: 0.34, room: 0.12, at: t + 0.32 });
    },

    footstep(surface: Surface) {
      const r = ready();
      if (!r) return;
      const t = now(r);
      if (t - lastStep < 0.11 && !offline) return;
      lastStep = t;
      stepSide ^= 1;
      stepVariant = (stepVariant + 1 + Math.floor(rand() * 4)) % 6;
      const [name, level, room] = surface === 'wood' ? ['footWood', 0.56, 0.14] as const
        : surface === 'rug' ? ['footRug', 0.36, 0.04] as const : ['footSnow', 0.32, 0] as const;
      shoot(r, r.bank.get(name, stepVariant), {
        level: level * range(rand, 0.82, 1.1),
        rate: range(rand, 0.93, 1.07),
        to: r.steps[stepSide],
        room,
        at: t,
      });
    },

    cork(position) {
      const r = ready();
      if (!r) return;
      const t = now(r);
      const to = r.near.at(position, t, 4);
      const level = nearGain(distance(position));
      shoot(r, r.bank.get('cork'), { level: 1.7 * level, to, room: 0.22, at: t });
      shoot(r, r.bank.get('fizz'), { level: 0.7 * level, to, room: 0.1, at: t + 0.06 });
    },

    fireworkLaunch: launchAt,
    fireworkBurst: burstAt,

    button() {
      const r = ready();
      if (r) shoot(r, r.bank.get('button'), { level: 0.72, room: 0.3 });
    },

    unwrap() {
      const r = ready();
      if (!r) return;
      r.gramophone.dip(0.4, 4);
      shoot(r, r.bank.get('unwrap'), { level: 0.66, hall: 0.34 });
    },

    rewrap() {
      const r = ready();
      if (r) shoot(r, r.bank.get('rewrap'), { level: 0.6, hall: 0.26 });
    },

    whaleSong(position) {
      const r = ready();
      if (!r) return;
      const t = now(r);
      const since = t - lastWhale;
      if (since < 2.5) return;
      lastWhale = t;
      const d = distance(position);
      const at = t + Math.min(0.6, travel(d));
      // over the anthem the whale sings in its key, and from far away
      const during = r.anthem.playing;
      const rate = during ? Math.pow(2, 3 / 12) : 1;
      // a second song on top of the first one comes in more gently
      const level = (during ? 0.28 : 0.45) * clamp(Math.pow(45 / Math.max(d, 10), 0.4), 0.45, 1.15)
        * (since < 7 ? 0.65 : 1);
      const buffer = r.bank.get('whale');
      shoot(r, buffer, { level: level * 0.62, rate, at, to: r.near.at(position, at, 10), hall: 1.5 });
      // and some of it arrives from everywhere at once, through the floor
      shoot(r, buffer, { level: level * 0.4, rate, at, hall: 0.5 });
      r.gramophone.dip(0.3, 9);
    },

    spout(position) {
      const r = ready();
      if (!r) return;
      const t = now(r);
      const d = distance(position);
      const at = t + Math.min(0.5, travel(d));
      const level = 0.62 * clamp(Math.pow(40 / Math.max(d, 8), 0.4), 0.45, 1.2);
      shoot(r, r.bank.get('spout'), { level, at, to: r.near.at(position, at, 3.5), hall: 0.5 });
    },

    countdown(n: number) {
      const r = ready();
      if (!r) return;
      const k = clamp(Math.round(n), 1, 10);
      r.gramophone.dip(0.3, 1.6);
      r.ambience.party(40);
      shoot(r, r.bank.get('tick', k), {
        level: 0.74 + (10 - k) * 0.026,
        room: 0.3,
        hall: k <= 3 ? 0.35 : 0.12,
      });
    },

    bell(index: number) {
      // the peal may hold the anthem back, whether or not it is heard (muted)
      if (rig && started && !disposed) rig.anthem.stroke(index);
      const r = ready();
      if (!r) return;
      r.gramophone.dip(0.18, 5);
      r.ambience.party(120);
      shoot(r, r.bank.get('bell'), { level: index >= 11 ? 0.66 : 0.48, hall: index >= 11 ? 0.55 : 0.28 });
    },

    cheer() {
      const r = ready();
      if (!r) return;
      const t = now(r);
      if (t - lastCheer < 0.5) return;
      lastCheer = t;
      cheerVariant ^= 1;
      const buffer = r.bank.get('cheer', cheerVariant);
      shoot(r, buffer, { level: 0.2, hall: 0.2, at: t });
      shoot(r, buffer, { level: 0.42, rate: 0.93, to: r.mixer.outdoorFx, at: t + 0.14 });
    },

    confetti() {
      const r = ready();
      if (!r) return;
      const t = now(r);
      const since = t - lastConfetti;
      if (since < 0.07) return;
      lastConfetti = t;
      shoot(r, r.bank.get('confetti'), { level: since < 0.5 ? 0.6 : 1.05, rate: range(rand, 0.92, 1.1), room: 0.22, at: t });
    },

    stamp() {
      const r = ready();
      if (r) shoot(r, r.bank.get('stamp'), { level: 0.6, room: 0.22 });
    },

    sparkle() {
      const r = ready();
      if (!r) return;
      const t = now(r);
      if (t - lastSparkle < 0.12) return;
      lastSparkle = t;
      sparkleVariant = (sparkleVariant + 1) % 3;
      shoot(r, r.bank.get('sparkle', sparkleVariant), { level: 0.22, hall: 0.4, at: t });
    },

    poke() {
      const r = ready();
      if (!r) return;
      r.ambience.flare();
      shoot(r, r.bank.get('poke'), { level: 0.85, to: r.ambience.hearth });
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      if (!rig) return;
      const { sched, ambience, gramophone, anthem, wonder, band, bank, mixer, ctx } = rig;
      anthem.dispose();
      wonder.dispose();
      gramophone.dispose();
      ambience.dispose();
      sched.dispose();
      band.dispose();
      bank.dispose();
      mixer.dispose();
      if (!external && (ctx as AudioContext).state !== 'closed') void (ctx as AudioContext).close();
      rig = null;
    },
  };
}
