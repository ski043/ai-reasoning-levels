// Cuts a file into windows that Whisper can hear in one go. A window ends where nobody speaks, so no word is ever cut
// and windows need not overlap, and long pauses are left out, because Whisper invents text for them.
import { RATE } from './mel';
import { STEP } from './voice';

/** Samples at 16 kHz from the start of the file. */
export interface Span { from: number; to: number }
export interface Window {
  /** What is to be heard, one piece after the other. Empty when nobody speaks up to `until`. */
  pieces: Span[];
  /** Where in the pieces somebody speaks. */
  voice: Span[];
  /** Everything before is done after this window. */
  until: number;
}

const steps = (seconds: number) => Math.round((seconds * RATE) / STEP);
/** A window has to fit into the 30 seconds that Whisper looks at. */
const MOST = steps(28), LEAST = steps(14);
/** Kept free on both sides of a voice. Pauses longer than twice this are shortened. */
const MARGIN = steps(0.4);
/** Waiting for more speech ends after so much of the file, so that there is progress even when hardly anybody speaks. */
const LONG = steps(60);
/** A voice starts above the first and ends below the second value. */
const ON = 0.5, OFF = 0.35;
/** Shorter pauses are part of the speech; shorter sounds are not a voice. */
const SHORT_PAUSE = steps(0.25), SHORT_SOUND = steps(0.1);
/** Longer pauses are not better places for a cut. */
const GOOD_PAUSE = steps(0.8);

/** Where somebody speaks, in steps. */
export function voiceSpans(voice: ArrayLike<number>): Span[] {
  const out: Span[] = [];
  for (let i = 0; i < voice.length; i++) {
    if (voice[i] < ON) continue;
    const from = i;
    while (i < voice.length && voice[i] >= OFF) i++;
    const last = out.at(-1);
    if (last && from - last.to < SHORT_PAUSE) last.to = i; else out.push({ from, to: i });
  }
  return out.filter((s) => s.to - s.from >= SHORT_SOUND);
}

export class Planner {
  private voice: number[] = [];
  private loud: number[] = [];

  /** `at`: the sample of the file with which the first step begins. */
  constructor(private at: number) {}

  /** For the next steps of the file: how likely there is a voice, and how loud it is. */
  push(voice: ArrayLike<number>, loud: ArrayLike<number>): void { this.voice.push(...Array.from(voice)); this.loud.push(...Array.from(loud)); }

  /** The next window, or null when more of the file is needed first. `ended`: there is no more. */
  next(ended: boolean): Window | null {
    const { length } = this.voice, spans = voiceSpans(this.voice), pieces = withMargin(spans, length);
    const total = pieces.reduce((sum, p) => sum + p.to - p.from, 0);
    if (total > MOST) return this.take(this.cut(pieces), spans);
    if (ended) return length ? this.take(length, spans) : null;
    const quiet = length - (spans.at(-1)?.to ?? 0);
    return length >= LONG && quiet >= 2 * MARGIN ? this.take(length - MARGIN, spans) : null;
  }

  private take(end: number, spans: Span[]): Window {
    const { at } = this;
    const voice = spans.filter((s) => s.from < end).map((s) => ({ from: s.from, to: Math.min(s.to, end) }));
    const toSamples = (s: Span): Span => ({ from: at + s.from * STEP, to: at + s.to * STEP });
    this.at += end * STEP;
    this.voice.splice(0, end);
    this.loud.splice(0, end);
    return { pieces: withMargin(voice, end).map(toSamples), voice: voice.map(toSamples), until: this.at };
  }

  /** The best place to end a window that would become too long: in a good pause, rather late than early. */
  private cut(pieces: Span[]): number {
    let best = 0, score = -1, length = 0, pause = 0;
    const candidates: number[] = [];
    pieces.forEach((piece, i) => {
      for (let s = piece.from; s < piece.to && length <= MOST; s++, length++) {
        pause = this.voice[s] < ON ? pause + 1 : 0;
        if (length < LEAST) continue;
        candidates.push(s);
        const value = Math.min(pause, GOOD_PAUSE) + (GOOD_PAUSE / 2) * ((length - LEAST) / (MOST - LEAST));
        if (pause >= 2 && value > score) { score = value; best = s + 1 - Math.floor(pause / 2); }
      }
      // Between two pieces there is a long pause.
      const next = pieces[i + 1];
      if (next && length >= LEAST && length <= MOST) { score = Infinity; best = Math.floor((piece.to + next.from) / 2); }
    });
    if (score >= 0) return best;
    // Somebody speaks without a breath: the most quiet place is most likely between two words.
    const around = (s: number) => this.loud[s - 1] + this.loud[s] + this.loud[s + 1];
    return candidates.slice(0, -1).reduce((a, b) => (around(b) < around(a) ? b : a));
  }
}

function withMargin(spans: Span[], length: number): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const from = Math.max(0, s.from - MARGIN), to = Math.min(length, s.to + MARGIN), last = out.at(-1);
    if (last && from <= last.to) last.to = to; else out.push({ from, to });
  }
  return out;
}
