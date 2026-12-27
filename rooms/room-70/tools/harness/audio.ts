// Test page for lib/room/audio: renders sounds and whole scenes through the real mixer into an
// OfflineAudioContext and sends them to tools/audio-check.mjs as raw 32-bit float stereo.
import { BONG_INTERVAL, RoomAudio, type Space } from "@/lib/room/audio";
import { CATALOGUE, SOUND_NAMES, type SoundName } from "@/lib/room/audio/catalogue";
import { Mixer } from "@/lib/room/audio/mixer";
import { renderNow, renderSteps } from "@/lib/room/audio/render";
import { SoundBank } from "@/lib/room/audio/soundBank";

const RATE = 48000;
const bank = new SoundBank(RATE);

const INSIDE: Space = { outside: 0, door: 0, catAwake: 0, catNear: 0, lamps: 1 };
const BALCONY: Space = { outside: 1, door: 0.6, catAwake: 0, catNear: 0, lamps: 1 };

interface Scene {
  seconds: number;
  /** The background is silent unless a scene asks for it. */
  ambience?: boolean;
  space?: (t: number) => Space;
  /** [time, action] pairs. */
  events: [number, (audio: RoomAudio) => void][];
}

const single = (name: SoundName, seconds: number, space = INSIDE): Scene => ({ seconds, space: () => space, events: [[0.05, (audio) => audio.play(name as never)]] });

/** A shortened version of the whole big moment, timed like the engine would do it. */
function surpriseScene(): Scene["events"] {
  const events: Scene["events"] = [
    [0.5, (a) => a.play("buttonPress")],
    [0.8, (a) => a.play("serviceBell")],
    [1.8, (a) => a.surprise.begin()],
    [4.8, (a) => a.surprise.paw()],
    [5.1, (a) => a.surprise.shake(7)],
    [12, (a) => a.surprise.settle()],
  ];
  const midnight = 15;
  for (let n = 1; n <= 12; n++) {
    const frameJitter = ((n * 7) % 5) * 0.012 - 0.024;
    events.push([midnight + (n - 1) * BONG_INTERVAL + frameJitter, (a) => a.surprise.bong(n)]);
  }
  events.push([midnight + 1.6, (a) => a.surprise.auldLangSyne()]);
  const kinds = ["peony", "ring", "willow", "crackle"] as const;
  for (let i = 0; i < 26; i++) {
    const t = midnight + 2.2 + i * 0.78 + 0.3 * Math.sin(i * 5.1);
    const pan = Math.sin(i * 2.3) * 0.9;
    events.push([t - 1.25, (a) => a.surprise.launch(pan)]);
    events.push([t, (a) => a.surprise.burst({ pan, distance: 9 + ((i * 11) % 23), size: 0.7 + ((i * 3) % 5) * 0.2, kind: kinds[i % 4] })]);
  }
  events.push([42, (a) => a.surprise.rewind()], [44.5, (a) => a.surprise.end()]);
  return events.sort((a, b) => a[0] - b[0]);
}

const SCENES: Record<string, Scene> = {
  ...Object.fromEntries(
    SOUND_NAMES.filter((name) => CATALOGUE[name].place === "guest" || ["clockStuck", "meow", "purr"].includes(name)).map((name) => [
      name,
      single(name, renderLength(name) + 0.8, name === "stepSnow" || CATALOGUE[name].place === "giant" ? BALCONY : INSIDE),
    ]),
  ),
  paw: { seconds: 8, space: () => BALCONY, events: [[0.05, (a) => a.surprise.paw()]] },
  bong: { seconds: 9, space: () => BALCONY, events: [[0.05, (a) => a.surprise.bong(1)]] },
  bongs: { seconds: 24, space: () => BALCONY, events: Array.from({ length: 12 }, (_, i) => [0.05 + i * BONG_INTERVAL, (a: RoomAudio) => a.surprise.bong(i + 1)]) },
  song: { seconds: 24, space: () => BALCONY, events: [[0.05, (a) => a.surprise.auldLangSyne()]] },
  shake: { seconds: 14, space: () => BALCONY, events: [[0.05, (a) => a.surprise.shake(8)], [8, (a) => a.surprise.settle()]] },
  begin: { seconds: 8, space: () => BALCONY, events: [[0.05, (a) => a.surprise.begin()]] },
  rewind: { seconds: 9, events: [[0.05, (a) => a.surprise.rewind()], [3.4, (a) => a.surprise.end()]] },
  peony: { seconds: 5, space: () => BALCONY, events: [[0.05, (a) => a.surprise.launch(-0.3)], [1.4, (a) => a.surprise.burst({ pan: -0.3, distance: 12, size: 1, kind: "peony" })]] },
  willow: { seconds: 6, space: () => BALCONY, events: [[0.05, (a) => a.surprise.burst({ pan: 0.3, distance: 16, size: 1.4, kind: "willow" })]] },
  crackle: { seconds: 5, space: () => BALCONY, events: [[0.05, (a) => a.surprise.burst({ pan: 0, distance: 12, size: 1, kind: "crackle" })]] },
  ring: { seconds: 5, space: () => BALCONY, events: [[0.05, (a) => a.surprise.burst({ pan: 0, distance: 12, size: 0.8, kind: "ring" })]] },
  gramophone: { seconds: 80, events: [[0.05, (a) => a.setGramophone(true)], [76, (a) => a.setGramophone(false)]] },
  ambienceInside: { seconds: 24, ambience: true, events: [] },
  ambienceOutside: { seconds: 24, ambience: true, space: () => BALCONY, events: [] },
  ambienceCat: { seconds: 24, ambience: true, space: () => ({ ...BALCONY, catAwake: 1, catNear: 1 }), events: [] },
  // Ten seconds inside, the door opens, out on the balcony, the door shuts behind the guest.
  walkOut: {
    seconds: 24,
    ambience: true,
    space: (t) => ({ ...INSIDE, door: t < 6 ? 0 : t < 7.5 ? (t - 6) / 1.5 : t < 16 ? 1 : Math.max(0, 1 - (t - 16)), outside: Math.min(1, Math.max(0, (t - 9) / 2)) }),
    events: [[6, (a) => a.play("doorOpen")], [15.7, (a) => a.play("doorClose")]],
  },
  surprise: { seconds: 50, ambience: true, space: () => BALCONY, events: surpriseScene() },
};

function renderLength(name: SoundName) {
  const { channels, rate } = renderNow({ name, take: 0, rate: RATE });
  return channels[0].length / rate;
}

async function renderScene(name: string) {
  const { seconds, events, ambience = false, space = () => INSIDE } = SCENES[name];
  const context = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  const audio = new RoomAudio();
  audio.attach(context, bank, { background: ambience });
  audio.setTickEnabled(ambience);
  const frame = () => audio.setSpace(space(context.currentTime));
  frame();
  await new Promise((done) => setTimeout(done)); // the echoes are plugged in
  // Stop the rendering many times, as if a frame had been drawn, and let the engine act.
  const step = 0.05;
  let next = 0;
  for (let i = 1; i * step < seconds; i++) {
    void context.suspend(i * step).then(async () => {
      frame();
      while (next < events.length && events[next][0] < i * step) events[next++][1](audio);
      await Promise.resolve();
      void context.resume();
    });
  }
  return context.startRendering();
}

const api = {
  scenes: Object.keys(SCENES),
  sounds: SOUND_NAMES,

  /** Gain of the whole mixer for a quiet tone. It should be 0 dB; see the make-up constants in mixer.ts. */
  async masterGain() {
    const context = new OfflineAudioContext(1, RATE, RATE);
    const mixer = new Mixer(context);
    mixer.setAudible(true, 0.01);
    const tone = new OscillatorNode(context, { frequency: 1000 });
    const level = new GainNode(context, { gain: 0.002 });
    tone.connect(level).connect(mixer.inlets.score.dry);
    tone.start();
    const samples = (await context.startRendering()).getChannelData(0).slice(RATE / 2);
    return 20 * Math.log10(Math.max(...samples) / 0.002);
  },

  /** Prepares everything and reports how long each recipe takes on one core. */
  timings() {
    return SOUND_NAMES.map((name) => {
      const steps = renderSteps({ name, take: 0, rate: RATE });
      const start = performance.now();
      let longest = 0;
      let step;
      do {
        const before = performance.now();
        step = steps.next();
        longest = Math.max(longest, performance.now() - before);
      } while (!step.done);
      const { channels, rate } = step.value;
      return { name, ms: Math.round(performance.now() - start), longestStepMs: Math.round(longest), seconds: +(channels[0].length / rate).toFixed(2), takes: CATALOGUE[name].takes ?? 1, megabytes: +((channels.length * channels[0].length * 4) / 2 ** 20).toFixed(2) };
    });
  },

  async exportScenes(server: string, names: string[]) {
    await bank.loadAll(SOUND_NAMES);
    for (const name of names) await send(server, `scene-${name}`, await renderScene(name));
  },

  /** The bare recipe, before mixing: useful to see what a single sound is made of. */
  async exportTakes(server: string, names: SoundName[]) {
    for (const name of names)
      for (let take = 0; take < (CATALOGUE[name].takes ?? 1); take++) await send(server, `take-${name}-${take}`, await bank.load(name, take));
  },
};

/** Plays the room for many minutes, faster than real time, and reports what is left over afterwards. */
async function endurance(minutes: number) {
  await bank.loadAll(SOUND_NAMES);
  const seconds = minutes * 60;
  const context = new OfflineAudioContext(1, seconds * RATE, RATE);
  const audio = new RoomAudio();
  audio.attach(context, bank);
  audio.setGramophone(true);
  const heap = () => Math.round((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 2 ** 20);
  const heapAtMinute: number[] = [];
  const names = SOUND_NAMES.filter((name) => CATALOGUE[name].place === "guest");
  let mostVoices = 0;
  let voicesLeft = -1;
  const step = 0.1;
  for (let i = 1; i * step < seconds; i++) {
    void context.suspend(i * step).then(() => {
      const t = i * step;
      const quiet = t > seconds - 12;
      audio.setSpace({ outside: 0.5 + 0.5 * Math.sin(t), door: 0.5 + 0.5 * Math.sin(t * 0.7), catAwake: 1, catNear: 0.5 + 0.5 * Math.sin(t * 1.3), lamps: Math.random() });
      if (!quiet && i % 4 === 0) audio.play(names[i % names.length] as never);
      if (!quiet && i % 700 === 100) audio.surprise.begin();
      if (!quiet && i % 700 === 130) audio.surprise.paw(), audio.surprise.shake(5);
      if (!quiet && i % 700 === 190) audio.surprise.settle(), audio.surprise.auldLangSyne();
      if (!quiet && i % 700 > 200 && i % 700 < 320 && i % 12 === 0) audio.surprise.bong(3), audio.surprise.burst({ pan: 0, distance: 12, size: 1, kind: "willow" });
      if (i % 700 === 450) audio.surprise.rewind(), audio.surprise.end();
      if (Math.abs(t - (seconds - 12)) < step / 2) audio.surprise.end(), audio.setGramophone(false), audio.setTickEnabled(false);
      mostVoices = Math.max(mostVoices, audio.stats.voices);
      if (i % 600 === 0) heapAtMinute.push(heap());
      voicesLeft = audio.stats.voices;
      void context.resume();
    });
  }
  await context.startRendering();
  return { minutes, mostVoices, voicesLeft, heapAtMinute };
}

/** How many times faster than real time the mixer renders a scene: a measure for the load on the audio thread. */
async function speed(name: string) {
  await bank.loadAll(SOUND_NAMES);
  const start = performance.now();
  await renderScene(name);
  return Math.round((SCENES[name].seconds * 1000) / (performance.now() - start));
}

/** Runs the real thing on the sound card for a while and reports stalls and forgotten voices. */
async function live(seconds: number, prepare = false) {
  const audio = new RoomAudio();
  if (prepare) audio.prepare();
  audio.play("stepWood"); // before unlock(): must do nothing and must not throw
  audio.setSpace(INSIDE);
  audio.surprise.bong(1);
  audio.setGramophone(true);

  let longestGap = 0;
  let last = performance.now();
  let running = true;
  const frame = () => {
    const now = performance.now();
    longestGap = Math.max(longestGap, now - last);
    last = now;
    audio.setSpace({ outside: 0.5 + 0.5 * Math.sin(now / 900), door: 1, catAwake: 1, catNear: 0.5 + 0.5 * Math.sin(now / 700), lamps: Math.random() });
    if (running) setTimeout(frame, 4);
  };
  frame();
  const start = performance.now();
  const pending = audio.unlock();
  const unlockMs = performance.now() - start;
  await pending;
  await new Promise((done) => setTimeout(done, 100));
  longestGap = 0;
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  let loaded = 0;
  while (performance.now() - start < 60000 && audio.stats.megabytes < 55) await wait(50), (loaded = performance.now() - start);

  const names = SOUND_NAMES.filter((name) => CATALOGUE[name].place === "guest");
  const end = performance.now() + seconds * 1000;
  let mostVoices = 0;
  let plays = 0;
  while (performance.now() < end) {
    audio.play(names[plays++ % names.length] as never, { pan: Math.random() * 2 - 1 });
    if (plays % 50 === 0) audio.surprise.begin();
    if (plays % 50 === 10) audio.surprise.paw(), audio.surprise.shake(1.5);
    if (plays % 50 === 20) audio.surprise.settle(), audio.surprise.bong(1), audio.surprise.auldLangSyne();
    if (plays % 50 > 20) audio.surprise.burst({ pan: 0, distance: 10, size: 1, kind: "ring" });
    if (plays % 50 === 40) audio.surprise.rewind();
    if (plays % 50 === 45) audio.surprise.end();
    mostVoices = Math.max(mostVoices, audio.stats.voices);
    await wait(40);
  }
  audio.surprise.end();
  audio.setGramophone(false);
  audio.setTickEnabled(false);
  await wait(10000);
  const left = audio.stats;
  running = false;
  audio.dispose();
  audio.play("coin");
  audio.surprise.paw();
  return { unlockMs, loadedAfterMs: Math.round(loaded), longestGapMs: Math.round(longestGap), plays, mostVoices, voicesLeft: left.voices, megabytes: Math.round(left.megabytes) };
}

async function send(server: string, name: string, buffer: AudioBuffer) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const interleaved = new Float32Array(buffer.length * channels.length);
  channels.forEach((samples, c) => samples.forEach((value, i) => (interleaved[i * channels.length + c] = value)));
  await fetch(`${server}/${name}?rate=${buffer.sampleRate}&channels=${channels.length}`, { method: "POST", body: interleaved, mode: "no-cors" });
}

Object.assign(window, { audioTest: { ...api, live, endurance, speed }, RoomAudio, __ready: true });
