// "Auld Lang Syne" (traditional Scottish melody), arranged for a music box that grows into
// hand bells and muted strings. Two beats last exactly as long as the pause between two strokes
// of the midnight bell, so the bell falls on the first and third beat of every bar.
import { curve, type Rng } from "../dsp";
import { finish, Tape } from "../tape";
import { handBell, jitter, stringBody, strings, tine } from "./instruments";
import { melody, pitch, pitches, tempoMap } from "./notation";

/** Seconds between two strokes of the midnight bell. */
export const BONG_INTERVAL = 1.15;
const BEAT = BONG_INTERVAL / 2;

/** From the first note to the first strong beat, where a stroke of the bell should fall. */
export const AULD_LANG_SYNE_PICKUP = BEAT;

const LAST_CHORD = 29; // beat of the final chord
const TUNE = `
  r:3 C5:1 |
  F5:1.5 E5:0.5 F5:1 A5:1 | G5:1.5 F5:0.5 G5:1 A5:1 | F5:1.5 F5:0.5 A5:1 C6:1 | D6:3 D6:1 |
  C6:1.5 A5:0.5 A5:1 F5:1 | G5:1.5 F5:0.5 G5:1 A5:1 | F5:1.5 D5:0.5 D5:1 C5:1 | F5:4
`;

interface Harmony {
  beat: number;
  beats: number;
  bass: number;
  voices: number[];
}

const chord = (beat: number, beats: number, bass: string, voices: string): Harmony => ({ beat, beats, bass: pitch(bass), voices: pitches(voices) });

const HARMONY = [
  chord(1, 2, "F3", "A3 C4 F4"), // F
  chord(3, 2, "D3", "A3 D4 F4"), // Dm
  chord(5, 2, "G2", "Bb3 D4 F4"), // Gm7
  chord(7, 2, "C3", "Bb3 C4 E4"), // C7
  chord(9, 2, "F2", "A3 C4 F4"), // F
  chord(11, 2, "A2", "A3 C4 F4"), // F/A
  chord(13, 2, "Bb2", "Bb3 D4 F4"), // Bb
  chord(15, 2, "G2", "Bb3 D4 G4"), // Gm
  chord(17, 2, "C3", "A3 C4 F4"), // F/C
  chord(19, 2, "D3", "A3 D4 F4"), // Dm
  chord(21, 2, "G2", "Bb3 D4 F4"), // Gm7
  chord(23, 2, "C3", "Bb3 C4 E4"), // C7
  chord(25, 2, "Bb2", "Bb3 D4 F4"), // Bb
  chord(27, 1, "G2", "Bb3 D4 G4"), // Gm
  chord(28, 1, "C3", "Bb3 E4 G4"), // C7
  chord(LAST_CHORD, 4, "F2", "A3 C4 F4 A4"), // F
];

/** Steady while the bell strikes, then a wide slowing-down into the last chord. */
const slowing = curve([[25, 1], [27, 0.88], [28.5, 0.7], [29, 0.66]]);

export function* auldLangSyne(rate: number, rng: Rng) {
  const seconds = tempoMap(34, (beat) => (60 / BEAT) * slowing(beat));
  const total = 22.6;
  const stage = [new Tape(rate, total, rng), new Tape(rate, total, rng)] as const;
  const orchestra = [new Tape(rate, total, rng), new Tape(rate, total, rng)] as const;
  // The first bar of the tune is only the pick-up: three beats of rest that are not played.
  const tune = melody(TUNE, 4, -3);

  // Music box, a little left of the middle. The far side hears it slightly later and softer.
  const box = new Tape(rate, total, rng);
  for (const note of tune) {
    const strong = (note.beat - 1) % 2 === 0 ? 0.06 : 0;
    const when = 0.012 + seconds(note.beat);
    tine(box, when + jitter(rng, 0.004), note.pitch, 0.4 + strong);
    tine(box, when + 0.012 + jitter(rng, 0.004), note.pitch + 12, 0.16 + strong / 2);
    if (note.beats >= 3 && note.beat < LAST_CHORD) tine(box, seconds(note.beat + 1.5), note.pitch + 12, 0.12);
    yield;
  }
  for (const { beat, beats, bass, voices } of HARMONY) {
    if (beat >= LAST_CHORD) continue;
    tine(box, 0.012 + seconds(beat), bass + 12, 0.2);
    // Broken chord in eighth notes, an octave above the strings.
    for (let i = 1; i < beats * 2; i++) tine(box, 0.012 + seconds(beat + i / 2) + jitter(rng, 0.005), voices[[1, 2, 0][(i - 1) % 3]] + 12, 0.11);
    yield;
  }
  stage[0].mix(box.samples, 0, 0.78);
  yield;
  stage[1].mix(box.samples, 0.00035, 0.62);
  yield;

  // Hand bells join in the third bar: first the chords, from bar five also the tune.
  const bells = [new Tape(rate, total, rng), new Tape(rate, total, rng)] as const;
  for (const { beat, voices } of HARMONY) {
    if (beat < 9) continue;
    const loudness = beat < 17 ? 0.09 : 0.13;
    voices.slice(-2).forEach((midi, i) => handBell(bells[i], seconds(beat) + 0.014 * i, midi + 12, loudness));
    yield;
  }
  for (const note of tune) {
    if (note.beat < 13) continue;
    const side = note.pitch % 2;
    handBell(bells[side], seconds(note.beat), note.pitch + 12, note.beat < 17 ? 0.08 : 0.125);
    yield;
  }
  // The last chord is rolled upwards like a string of small lights.
  pitches("F5 A5 C6 F6 A6 C7 F7").forEach((midi, i) => handBell(bells[i % 2], seconds(LAST_CHORD) + 0.25 + 0.17 * i, midi, 0.24 - 0.018 * i));
  for (const [i, side] of bells.entries()) {
    stage[i].mix(side.samples, 0, 0.8);
    stage[1 - i].mix(side.samples, 0.0005, 0.42);
    yield;
  }

  // Strings: silent at first, a glow under bar three, singing the tune from bar five.
  const swell = curve([[seconds(8.4), 0], [seconds(12), 0.5], [seconds(17), 0.85], [seconds(21), 1], [seconds(26), 0.9], [seconds(29.3), 1.25], [seconds(31), 0.85], [21.2, 0]]);
  const bow = (from: number, to: number, midi: number, level: number) => strings(orchestra, from, to, midi, (t) => level * swell(from + t));
  for (const { beat, beats, bass, voices } of HARMONY) {
    if (beat < 9) continue;
    const from = seconds(beat) - 0.12;
    const to = beat === LAST_CHORD ? 21 : seconds(beat + beats) - 0.1;
    bow(from, to, bass, 0.26);
    yield;
    for (const midi of voices) {
      bow(from, to, midi, 0.19);
      yield;
    }
  }
  for (const note of tune) {
    if (note.beat < 17) continue;
    bow(seconds(note.beat) - 0.08, note.beat === LAST_CHORD ? 21 : seconds(note.beat + note.beats) - 0.12, note.pitch - 12, 0.27);
    yield;
  }
  for (const [i, side] of orchestra.entries()) {
    stage[i].mix(stringBody(side).samples, 0, 0.62);
    yield;
  }
  return finish(stage, 1.5);
}
