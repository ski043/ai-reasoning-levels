// A tiny way to write music as text: "C5:1 F5:1 A5:1 | C6:2 A5:1". A note is name, octave and
// length in beats; "r" is a rest; bars are checked, so a typing mistake cannot shift the piece.

export interface Note {
  /** Position in beats from the start of the piece. */
  beat: number;
  beats: number;
  /** MIDI number; 69 = A4 = 440 Hz. */
  pitch: number;
}

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function pitch(name: string) {
  const match = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!match) throw new Error(`Not a note: ${name}`);
  const [, letter, accidental, octave] = match;
  return 12 * (Number(octave) + 1) + SEMITONES[letter] + (accidental === "#" ? 1 : accidental === "b" ? -1 : 0);
}

export const pitches = (names: string) => names.split(" ").map(pitch);

export const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export function melody(text: string, beatsPerBar: number, firstBeat = 0): Note[] {
  const notes: Note[] = [];
  let beat = firstBeat;
  for (const [index, bar] of text.split("|").entries()) {
    const start = beat;
    for (const word of bar.trim().split(/\s+/)) {
      const [name, length] = word.split(":");
      const beats = Number(length);
      if (name !== "r") notes.push({ beat, beats, pitch: pitch(name) });
      beat += beats;
    }
    if (Math.abs(beat - start - beatsPerBar) > 1e-6) throw new Error(`Bar ${index + 1} has ${beat - start} beats: ${bar}`);
  }
  return notes;
}

/** Converts beats to seconds for a tempo that changes. `tempo` gives beats per minute at a beat. */
export function tempoMap(beats: number, tempo: (beat: number) => number) {
  const steps = 24;
  const times = new Float64Array(beats * steps + 1);
  for (let i = 1; i < times.length; i++) times[i] = times[i - 1] + 60 / tempo((i - 0.5) / steps) / steps;
  return (beat: number) => {
    const x = Math.min(beat * steps, times.length - 1);
    const i = Math.min(Math.floor(x), times.length - 2);
    return times[i] + (times[i + 1] - times[i]) * (x - i);
  };
}
