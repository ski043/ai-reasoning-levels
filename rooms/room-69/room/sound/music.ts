/** The two pieces of music: a waltz for the gramophone, and the song that is sung at midnight, on a music box. */
import { Tape, dice, type Partial } from "./tape.ts";

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "F#4" or "Eb5" in hertz. */
const pitch = (name: string) => {
  const [, letter, sign, octave] = /^([A-G])([#b]?)(\d)$/.exec(name)!;
  return 440 * 2 ** ((NAMES[letter] + (sign === "#" ? 1 : sign === "b" ? -1 : 0) + (Number(octave) - 4) * 12 - 9) / 12);
};
/** "B4:2 D5" becomes notes with a length in beats. "-" is a rest. */
const notes = (line: string) => {
  let beat = 0;
  return line.trim().split(/[\s|]+/).map((word) => {
    const [name, long = "1"] = word.split(":");
    const note = { name, beat, long: Number(long) };
    beat += note.long;
    return note;
  }).filter(({ name }) => name !== "-");
};

const CHORDS: Record<string, string[]> = {
  G: ["G2", "B3", "D4", "G4"], G7: ["G2", "B3", "D4", "F4"], C: ["C3", "C4", "E4", "G4"], Cm: ["C3", "C4", "Eb4", "G4"], D7: ["D3", "A3", "C4", "F#4"],
  E7: ["E3", "B3", "D4", "G#4"], A7: ["A2", "A3", "C#4", "G4"], F: ["F2", "A3", "C4", "F4"], Bb: ["Bb2", "Bb3", "D4", "F4"], C7: ["C3", "Bb3", "E4", "G4"], Dm: ["D3", "A3", "D4", "F4"],
};

const WALTZ = {
  beat: 0.385,
  chords: "G G D7 D7 D7 D7 G G G G7 C C Cm G D7 G  C C G G D7 D7 G G7 C Cm G E7 A7 D7 G G",
  lead: `B4:2 D5 | G5:3 | F#5:2 E5 | C5:3 | A4:2 C5 | E5:3 | D5:2 B4 | B4:3 | B4:2 D5 | G5:2 F5 | E5:3 | C5 D5 E5 | Eb5:2 C5 | D5:2 B4 | A4 E5 F#5 | G5:2 - |
         E5 F5 E5 | G5:3 | D5 E5 D5 | B4:3 | C5 D5 C5 | A5:2 F#5 | G5:2 D5 | F5:3 | E5 F5 E5 | G5:2 Eb5 | D5 E5 D5 | D5:2 B4 | C#5:2 E5 | F#5:2 A5 | G5:3 | - - -`,
};

/** A waltz for a small salon orchestra: a singing lead, a second voice below, bass and two soft chords in every bar. */
export function waltz() {
  const { beat, chords, lead } = WALTZ;
  const bars = chords.trim().split(/\s+/);
  const t = new Tape(bars.length * 3 * beat, 90);
  const swing = (at: number) => at + (at % 3 >= 1 && at % 3 < 2 ? -0.06 : 0); // the second beat comes a little early, as in Vienna
  bars.forEach((name, bar) => {
    const [bass, ...upper] = CHORDS[name].map(pitch);
    const at = bar * 3 * beat;
    t.ring(at, [[bass, 1, 0.34], [bass * 2, 0.5, 0.22], [bass * 3, 0.22, 0.12]], 0.30);
    for (const count of [1, 2]) for (const p of upper) t.ring(swing(bar * 3 + count) * beat, [[p, 1, 0.13], [p * 2, 0.4, 0.08], [p * 3, 0.22, 0.05]], count === 1 ? 0.085 : 0.07);
  });
  const all = notes(lead);
  for (const { name, beat: from, long } of all) {
    const p = pitch(name), seconds = long * beat * 0.97;
    const bow = (s: number) => Math.min(1, (s * seconds) / 0.05, ((1 - s) * seconds) / 0.07) * (0.85 + 0.15 * Math.sin(Math.PI * s));
    const vibrato = (s: number) => 1 + 0.006 * Math.min(1, s * 3) * Math.sin(s * seconds * 36);
    t.sing(from * beat, seconds, (s) => p * vibrato(s), (s) => 0.17 * bow(s), [1, 0.55, 0.36, 0.22, 0.13, 0.08]);
    // the second voice stays on the nearest note of the chord below
    const chord = CHORDS[bars[Math.min(bars.length - 1, Math.floor(from / 3))]].slice(1).map(pitch).flatMap((q) => [q, q * 2]);
    const below = chord.filter((q) => q < p / 1.15).sort((a, b) => b - a)[0];
    if (below) t.sing(from * beat, seconds, (s) => below * vibrato(s + 0.2), (s) => 0.075 * bow(s), [1, 0.4, 0.3, 0.12]);
  }
  // an old record: every turn brings the same scratches
  const chance = dice(4);
  const turn = 60 / 78;
  const scratches = Array.from({ length: 14 }, () => [chance() * turn, chance() ** 2]);
  for (let from = 0; from < bars.length * 3 * beat - turn; from += turn) {
    for (const [at, much] of scratches) if (chance() > 0.25) t.breath(from + at, 0.003, 3000, 0.7, much * 0.5);
  }
  t.breath(0, bars.length * 3 * beat, 2400, 0.4, 0.018);
  return t.finish();
}

// "Auld Lang Syne", a Scottish song so old that nobody owns it.
const SONG = {
  beat: 0.435, // it has to end before the clock is wound back
  pickup: 1,
  chords: "F C7 F Bb F C7 Bb:2 C7:2 F  F C7 F Bb F C7 Bb:2 C7:2 F",
  lead: `C4 | F4:1.5 F4:0.5 F4 A4 | G4:1.5 F4:0.5 G4 A4 | F4:1.5 F4:0.5 A4 C5 | D5:3 D5 | C5:1.5 A4:0.5 A4 F4 | G4:1.5 F4:0.5 G4 A4 | F4:1.5 D4:0.5 D4 C4 | F4:3 D5 |
         C5:1.5 A4:0.5 A4 F4 | G4:1.5 F4:0.5 G4 D5 | C5:1.5 A4:0.5 A4 C5 | D5:3 D5 | C5:1.5 A4:0.5 A4 F4 | G4:1.5 F4:0.5 G4 A4 | F4:1.5 D4:0.5 D4 C4 | F4:4`,
};

/** A tooth of the comb of a music box. Its overtones lie far above, and are gone at once. */
const tooth = (p: number): Partial[] => [[p, 1, 0.85], [p * 1.003, 0.35, 0.7], [p * 2.01, 0.22, 0.4], [p * 6.27, 0.28, 0.06], [p * 9.8, 0.10, 0.03]];

export function song() {
  const { beat, pickup, chords, lead } = SONG;
  const melody = notes(lead);
  const last = melody.at(-1)!;
  const t = new Tape((last.beat + last.long + 5) * beat, 91);
  for (const { name, beat: from, long } of melody) {
    // the drum of the box runs slower towards the end
    t.ring(slow(from) * beat, tooth(pitch(name) * 4), long > 1 ? 0.55 : 0.45);
    t.ring(slow(from) * beat, tooth(pitch(name) * 2), 0.30);
  }
  let at = pickup;
  for (const word of chords.trim().split(/\s+/)) {
    const [name, long = "4"] = word.split(":");
    const [bass, ...upper] = CHORDS[name].map(pitch);
    const figure = [bass * 4, upper[0] * 2, upper[1] * 2, upper[2] * 2, upper[1] * 2, upper[2] * 2, upper[0] * 2, upper[1] * 2];
    for (let k = 0; k < Number(long) * 2; k++) t.ring(slow(at + k / 2) * beat, tooth(figure[k % figure.length]), k ? 0.12 : 0.24);
    // breath of an organ far away
    for (const p of [bass * 2, ...upper]) t.sing(slow(at) * beat, Number(long) * beat * 1.12, p, (s) => 0.020 * Math.min(1, s * 5, (1 - s) * 5), [1, 0.4, 0.15]);
    at += Number(long);
  }
  // one last chord, from the bottom up
  ["F3", "C4", "F4", "A4", "C5", "F5"].forEach((name, k) => t.ring((slow(last.beat) + 1.5 + k * 0.28) * beat, tooth(pitch(name) * 2), 0.3));
  return t.finish();
}
const slow = (at: number) => at + Math.max(0, at - 56) ** 2 * 0.016;
