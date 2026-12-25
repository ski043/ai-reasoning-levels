// "The Room Inside the Room": an original waltz for a little pinned-cylinder
// music box, 32 bars in D major, written for this hotel room.
//
// Bars 1-16 rock along on broken chords under a tune that keeps leaping up a
// sixth and settling back; bars 17-32 turn towards B minor, switch to an
// oom-pah-pah and climb to the top of the comb before finding their way home.

import { burst, mode, mtof, normalise, rand } from "./dsp.ts";
import type { Rig } from "./rig.ts";

/** Seconds per beat (three to a bar). */
export const BEAT = 0.43;

// One string per bar, "note:beats".
export const MELODY = [
  "A5:1 F#6:1.5 E6:.5", "D6:2 B5:1", "B5:1 G6:1.5 F#6:.5", "E6:2 C#6:1",
  "D6:1 A5:1 F#6:1", "A6:1.5 F#6:.5 C#6:1", "D6:1 E6:1 F#6:1", "E6:2 G6:1",
  "A5:1 F#6:1.5 E6:.5", "D6:1 F#6:1 C7:1", "B6:1.5 A6:.5 G6:1", "A#6:2 G6:1",
  "A6:1.5 F#6:.5 D6:1", "D#6:1 F#6:1 B6:1", "G6:1 E6:1 C#6:1", "D6:3",

  "F#6:2 D6:1", "C#6:2 A5:1", "B5:1 C#6:1 D6:1", "F#6:2 A5:1",
  "G6:1.5 F#6:.5 E6:1", "F#6:1.5 E6:.5 D6:1", "E6:1 D6:1 G#5:1", "A5:1 C#6:1 E6:1",
  "F#6:2 B6:1", "A#6:2 C#6:1", "D6:1 G6:1 B6:1", "A6:2 F#6:1",
  "G6:1 B6:1 D7:1", "C#7:1.5 B6:.5 G6:1", "F#6:1 D6:1 A5:1", "B5:1 C#6:1 E6:1",
];

// Bass note and two upper notes for each bar.
const CHORDS = [
  "D4 A4 F#5", "B3 F#4 D5", "G4 B4 D5", "A3 E4 C#5",
  "D4 A4 F#5", "F#4 A4 C#5", "G4 B4 D5", "A3 E4 G4",
  "D4 A4 F#5", "D4 A4 C5", "G4 B4 D5", "G4 A#4 D5",
  "F#4 A4 D5", "B3 A4 D#5", "E4 G4 A4", "D4 A4 F#5",

  "B3 F#4 D5", "F#4 A4 C#5", "G4 B4 D5", "D4 A4 F#5",
  "E4 B4 G5", "F#4 B4 D5", "E4 G#4 D5", "A3 E4 C#5",
  "B3 F#4 D5", "F#4 A#4 E5", "G4 B4 D5", "F#4 A4 D5",
  "E4 B4 D5", "A3 E4 G4", "D4 A4 F#5", "A3 G4 C#5",
];

export type Note = { beat: number; midi: number; velocity: number };

const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function toMidi(name: string): number {
  const sharp = name[1] === "#";
  return 12 * (Number(name.slice(sharp ? 2 : 1)) + 1) + SEMITONE[name[0]] + (sharp ? 1 : 0);
}

export function score(): Note[] {
  const notes: Note[] = [];
  MELODY.forEach((bar, i) => {
    let beat = i * 3;
    for (const token of bar.split(" ")) {
      const [name, length] = token.split(":");
      notes.push({ beat, midi: toMidi(name), velocity: beat % 3 === 0 ? 1 : 0.82 });
      beat += Number(length);
    }
    const [bass, mid, high] = CHORDS[i].split(" ").map(toMidi);
    const start = i * 3;
    if (i === 15) {
      // The middle cadence is rolled.
      [bass, mid, 74, high, 81].forEach((midi, k) => notes.push({ beat: start + k * 0.22, midi, velocity: 0.42 }));
    } else if (i < 16) {
      notes.push({ beat: start, midi: bass, velocity: 0.58 });
      notes.push({ beat: start + 1, midi: mid, velocity: 0.34 });
      notes.push({ beat: start + 2, midi: high, velocity: 0.3 });
    } else {
      notes.push({ beat: start, midi: bass, velocity: 0.6 });
      for (const beat of [start + 1, start + 2]) {
        notes.push({ beat, midi: mid, velocity: 0.22 });
        notes.push({ beat: beat + 0.03, midi: high, velocity: 0.2 });
      }
    }
  });
  return notes.sort((a, b) => a.beat - b.beat);
}

type Session = {
  level: GainNode;
  sources: Set<AudioScheduledSourceNode>;
  /** Context time of beat 0 of the current time round the cylinder. */
  origin: number;
  next: number;
};

export type MusicBox = ReturnType<typeof createMusicBox>;

export function createMusicBox(rig: Rig) {
  const { ctx } = rig;
  const notes = score();
  const loopSeconds = MELODY.length * 3 * BEAT;

  // The wooden case: thin at the bottom, a little honk in the middle.
  const lid = rig.filter("highpass", 210, 0.7);
  const body = ctx.createBiquadFilter();
  body.type = "peaking";
  body.frequency.value = 1250;
  body.Q.value = 1.1;
  body.gain.value = 3.5;
  rig.chain(lid, body, rig.voice(1, { bus: rig.music, room: 0.32, hall: 0.28 }));

  const tines = new Map<number, AudioBuffer>();
  const tine = (midi: number): AudioBuffer => {
    let buffer = tines.get(midi);
    if (buffer) return buffer;
    const f = mtof(midi);
    const tau = 0.62 * Math.min(1.6, (880 / f) ** 0.55);
    buffer = rig.oneShot(tau * 6, (d, sr) => {
      mode(d, sr, 0, f, tau, 1, 0.0012);
      mode(d, sr, 0, f * 2, tau * 0.3, 0.09, 0.001);
      // The high, quickly dying "tink" of a clamped steel tooth.
      mode(d, sr, 0, f * 6.27 < 9500 ? f * 6.27 : f * 3.01, 0.03, 0.17);
      burst(d, sr, 0, { amp: 0.07, tau: 0.0008, hp: 3000, lp: 8000 });
      normalise(d, 0.7);
    });
    tines.set(midi, buffer);
    return buffer;
  };

  let click: AudioBuffer | null = null;
  const ratchet = () =>
    (click ??= rig.oneShot(0.09, (d, sr) => {
      burst(d, sr, 0.001, { amp: 1.2, tau: 0.0014, hp: 1100, lp: 7000 });
      mode(d, sr, 0.001, 1730, 0.008, 0.45);
      mode(d, sr, 0.001, 2960, 0.006, 0.3);
      mode(d, sr, 0.001, 335, 0.018, 0.45);
      normalise(d, 0.8);
    }));

  let session: Session | null = null;

  /** Three turns of the key, then the spring takes the strain. */
  const windUp = (at: number, dest: AudioNode, sources: Set<AudioScheduledSourceNode>) => {
    let t = at + 0.02;
    for (let turn = 0; turn < 3; turn++) {
      for (let k = 0; k < 5 + turn; k++) {
        sources.add(
          rig.play(ratchet(), t, dest, { gain: rand(0.16, 0.24), rate: 0.95 + turn * 0.07 + k * 0.012 }),
        );
        t += 0.066 - k * 0.0035;
      }
      t += 0.14;
    }
    sources.add(rig.play(ratchet(), t, dest, { gain: 0.27, rate: 0.62 }));
    return t;
  };

  return {
    warmups: (): (() => void)[] => [...new Set(notes.map((n) => n.midi))].map((midi) => () => void tine(midi)),

    get playing(): boolean {
      return session !== null;
    },

    start(): void {
      if (session) return;
      const t = ctx.currentTime + 0.01;
      const level = rig.gain(1);
      level.connect(lid);
      const sources = new Set<AudioScheduledSourceNode>();
      const released = windUp(t, level, sources);

      // The governor's faint fluttering whirr under the tune.
      const whirr = rig.loop(rig.noise.white, released);
      const flutter = rig.gain(0.0032);
      const wobble = rig.oscillator("sine", 11);
      rig.modulate(wobble, flutter.gain, 0.0018);
      wobble.start(released);
      rig.chain(whirr, rig.filter("bandpass", 2700, 2.5), flutter, level);
      sources.add(whirr).add(wobble);

      session = { level, sources, origin: released + 0.22, next: 0 };
    },

    stop(): void {
      if (!session) return;
      const { level, sources } = session;
      const t = ctx.currentTime;
      level.gain.setTargetAtTime(0, t, 0.09);
      for (const src of sources) src.stop(t + 0.6);
      // The lid catch.
      rig.play(ratchet(), t + 0.02, lid, { gain: 0.28, rate: 0.7 });
      session = null;
    },

    /** Pin every note that falls before `horizon`. */
    tick(horizon: number): void {
      const s = session;
      if (!s) return;
      const now = ctx.currentTime;
      for (;;) {
        const note = notes[s.next];
        let at = s.origin + note.beat * BEAT;
        if (at < now - 0.04) {
          // Fallen behind: pick up where we were instead of rushing.
          s.origin += now + 0.1 - at;
          at = now + 0.1;
        }
        if (at > horizon) break;
        const src = rig.play(tine(note.midi), at + rand(0, 0.008), s.level, {
          gain: note.velocity * rand(0.14, 0.165),
          rate: 1 + rand(-0.0012, 0.0012),
          pan: Math.max(-0.45, Math.min(0.45, (note.midi - 80) / 40)),
        });
        s.sources.add(src);
        src.onended = () => s.sources.delete(src);
        if (++s.next === notes.length) {
          s.next = 0;
          s.origin += loopSeconds;
        }
      }
    },
  };
}
