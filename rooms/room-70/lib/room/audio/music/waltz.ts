// "Waltz for a Small World": the tune of the music box in the base of the snow globe.
// Original composition, F major, 32 bars (A 8, A' 8, B 8, A" 8), played from a worn 78 rpm record.
import { clamp, curve, type Rng } from "../dsp";
import { finish, Tape } from "../tape";
import { jitter, tine } from "./instruments";
import { melody, pitch, pitches, tempoMap } from "./notation";

const BEATS_PER_BAR = 3;

const TUNE = `
  C5:1 F5:1 A5:1 | C6:2 A5:1 | Bb5:2 G5:1 | E5:3 |
  C5:1 E5:1 G5:1 | A5:2 F5:1 | B5:1 A5:1 G5:1 | G5:3 |
  C5:1 F5:1 A5:1 | C6:2 A5:1 | Bb5:2 D6:1 | C6:1.5 Bb5:0.5 G5:1 |
  A5:2 C6:1 | D6:2 Db6:1 | C6:1 A5:1 G5:1 | F5:3 |
  A5:2 D6:1 | C#6:2 A5:1 | D6:2 F6:1 | D6:2 B5:1 |
  D6:1 C6:1 Bb5:1 | C6:2 A5:1 | Bb5:1 A5:1 G5:1 | A5:1 G5:2 |
  C5:1 F5:1 A5:1 | C6:2 A5:1 | D6:2 C6:1 | Db6:1 Bb5:1 G5:1 |
  A5:2 C6:1 | F#5:1 A5:1 C6:1 | Bb5:1 G5:1 E5:1 | F5:3
`;

/** A quiet second voice that answers while the tune holds a long note. */
const ANSWER = `
  r:3 | r:1 F5:1 r:1 | r:3 | r:1 G5:0.5 Bb5:0.5 C6:1 |
  r:3 | r:1 D5:1 r:1 | r:3 | r:1 E5:0.5 G5:0.5 Bb5:1 |
  r:3 | r:1 F5:1 r:1 | r:1 F5:1 G5:1 | r:3 |
  r:1 F5:1 F5:1 | r:1 F5:1 F5:1 | r:3 | r:1 A5:0.5 C6:0.5 F6:1 |
  r:1 F5:1 r:1 | r:1 E5:1 r:1 | r:1 A5:1 r:1 | r:1 G5:1 r:1 |
  r:3 | r:1 F5:1 r:1 | r:3 | r:1 F5:1 E5:1 |
  r:3 | r:1 F5:1 r:1 | r:1 F5:1 A5:1 | r:3 |
  r:1 F5:1 F5:1 | r:3 | r:3 | r:1 A5:0.5 C6:0.5 F6:0.5 A6:0.5
`;

/** Harmony, one line per bar: bass, then the inner voices. After ">" the chord of the last beat, if it changes. */
const HARMONY = [
  "F3 C4 F4 A4", // F
  "D3 C4 F4 A4", // Dm7
  "G3 Bb3 D4 F4", // Gm7
  "C3 Bb3 E4 G4", // C7
  "A3 C4 E4 G4", // Am7
  "D3 A3 D4 F4", // Dm
  "G3 B3 D4 F4", // G7, on the way to C
  "C3 Bb3 E4 G4", // C7

  "F3 C4 F4 A4", // F
  "D3 C4 F4 A4", // Dm7
  "G3 Bb3 D4 F4", // Gm7
  "C3 Bb3 E4 G4", // C7
  "A3 C4 F4 A4", // F/A
  "Bb3 D4 F4 Bb4 > Bb3 Db4 F4 G4", // Bb, then B flat minor sixth: a cloud passes
  "C4 F4 A4 C5 > C4 Bb3 E4 G4", // F/C, C7
  "F3 A3 C4 F4", // F

  "D4 F4 A4 D5", // Dm; from here the bass walks down in half steps
  "C#4 E4 G4 A4", // A7/C#
  "C4 F4 A4 D5", // Dm/C
  "B3 D4 F4 G4", // G7/B
  "Bb3 D4 F4 Bb4", // Bb
  "A3 C4 F4 A4", // F/A
  "G3 Bb3 D4 F4", // Gm7
  "C3 Bb3 F4 G4 > C4 Bb3 E4 G4", // C7sus4, C7

  "F3 C4 F4 A4", // F
  "D3 C4 F4 A4", // Dm7
  "Bb3 D4 F4 A4", // Bbmaj7
  "Bb3 Db4 F4 G4", // Bbm6
  "C4 F4 A4 C5", // F/C
  "F#3 C4 D4 A4", // D7/F#
  "G3 Bb3 D4 F4 > C4 Bb3 E4 G4", // Gm7, C7
  "F3 A3 C4 F4", // F
];

/** The spring breathes: each four-bar phrase leans forward and relaxes; the cadences slow down. */
const rubato = curve([[0, 0.9], [1.6, 1.02], [2.8, 1.03], [3.6, 0.95], [4, 0.9]]);
const cadence = curve([[0, 1], [0.9, 0.96], [1.7, 0.84], [2, 0.88]]);

function tempo(beat: number) {
  const bar = beat / BEATS_PER_BAR;
  const endsSection = [14, 22, 30].find((start) => bar >= start && bar < start + 2);
  return 91 * rubato(bar % 4) * (endsSection === undefined ? 1 : cadence(bar - endsSection));
}

/** What a horn gramophone lets through: no bass, a nasal, friendly middle, no brilliance. */
function* throughTheHorn(tape: Tape) {
  tape.highpass(165, 0.8).peak(430, 0.9, 3).peak(960, 1.3, 4.5);
  yield;
  tape.peak(2050, 1.8, 3).lowpass(4600, 0.75).lowpass(6200, 0.7);
  yield;
  tape.saturate(0.75);
  yield;
}

export function* waltz(rate: number, rng: Rng) {
  const bars = HARMONY.length;
  const beats = bars * BEATS_PER_BAR;
  const seconds = tempoMap(beats, tempo);
  const length = seconds(beats);
  const ringing = 4;
  const tape = new Tape(rate, length + ringing, rng);
  const play = (beat: number, midi: number, loudness: number) => {
    // Beat two comes a touch early, as every waltz player does it.
    const lilt = Math.abs((beat % BEATS_PER_BAR) - 1) < 0.01 ? -0.016 : 0;
    tine(tape, 0.02 + seconds(beat) + lilt + jitter(rng, 0.006), midi, loudness);
  };

  for (const note of melody(TUNE, BEATS_PER_BAR)) {
    const bar = Math.floor(note.beat / BEATS_PER_BAR);
    const arch = Math.sin((Math.PI * ((note.beat % 12) + 1.5)) / 13.5);
    const loudness = 0.36 + 0.12 * arch + (note.beat % BEATS_PER_BAR === 0 ? 0.05 : 0);
    play(note.beat, note.pitch, loudness);
    // In the last part the comb plays the tune in octaves.
    if (bar >= 24) play(note.beat + 0.03, note.pitch + 12, 0.34 * loudness);
    // Long notes are plucked again very softly by a neighbouring tine, the music box way to hold a tone.
    if (note.beats >= 3 && bar !== 31) play(note.beat + 2.5, note.pitch, 0.3 * loudness);
    yield;
  }
  for (const note of melody(ANSWER, BEATS_PER_BAR)) play(note.beat, note.pitch, 0.14);
  yield;

  for (const [bar, line] of HARMONY.entries()) {
    const [first, last = first] = line.split(" > ");
    const start = bar * BEATS_PER_BAR;
    const [bass, ...inner] = pitches(first);
    const [lastBass, ...lastInner] = pitches(last);
    const flowing = (bar >= 16 && bar < 24) || bar >= 26;
    play(start, bass, 0.27);
    if (bar === 0 || bar === 31) play(start, pitch("F4"), 0.12);
    if (flowing) {
      // Broken chords in eighth notes under the middle part.
      const pattern = [inner[0], inner[1], inner[2], lastInner[1], lastInner[0]];
      pattern.forEach((midi, i) => play(start + 0.5 * (i + 1), midi, 0.14 - 0.01 * i));
    } else {
      inner.slice(0, 2).forEach((midi, i) => play(start + 1 + 0.025 * i, midi, 0.13));
      lastInner.slice(1).forEach((midi, i) => play(start + 2 + 0.025 * i, midi, 0.105));
    }
    if (last !== first) play(start + 2, lastBass, 0.17);
    yield;
  }

  // The clockwork: a soft whirr of the governor and the ticking of small gears.
  const governor = (t: number) => 0.7 + 0.3 * Math.sin(2 * Math.PI * 15.2 * t);
  tape.noise(0, length + ringing, { center: 1250, q: 1.2, gain: (t) => 0.0032 * governor(t) });
  yield;
  for (let t = 0; t < length; t += 1 / 7.6) tape.strike(t + jitter(rng, 0.004), [[1900, 1, 0.008], [3300, 0.7, 0.006]], { gain: rng.range(0.006, 0.014), contact: 0.0002 });
  yield;

  yield* throughTheHorn(tape);
  const [samples] = finish(tape, 1);
  // What still rings after the last bar rings into the first one.
  const loop = samples.slice(0, Math.round(length * rate));
  for (let i = loop.length; i < samples.length; i++) loop[i - loop.length] += samples[i] * clamp(1 - (i - loop.length) / (ringing * rate));
  return [loop];
}
