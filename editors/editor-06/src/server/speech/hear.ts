// Has Whisper write down one window, and distrusts what it writes: it repeats itself, leaves out parts, and invents
// text for sounds that are no speech.
import { deflateSync } from 'node:zlib';
import type { Range } from '@shared/audio/base';
import type { SpokenWord } from '@shared/speech';
import { timeWords, wordsOf, type TimedWord } from './align';
import { RATE } from './mel';
import { fineLevels, settle } from './times';
import { PLACES, type Encoded, type Whisper, type Written } from './whisper';
import type { Window } from './windows';

export interface Heard extends Window { /** The pieces, one after the other, at 16 kHz. */ sound: Float32Array }
export type Writer = Pick<Whisper, 'encode' | 'write' | 'attention' | 'tokens'>;

/** Whisper has learned to leave out "um" and "uh", but people want to find and cut them. After a text full of them it writes them down. */
const PROMPTS: Record<string, string> = {
  en: ' Um, today I, uh, want to show you, um, how it works.',
  de: ' Ähm, ich, äh, zeige euch heute, ähm, wie das geht.',
};
/** After the first try without the prompt; with a little chance added, it finds a way out of a loop. */
const TEMPERATURES = [0, 0.2, 0.4, 0.6, 0.8];
/** Mean log probability below which another try is worth it. */
const DOUBTFUL = -1;
/** Seconds of voice without any word after which this part is heard again on its own. */
const MISSED = 2;

/** The words of one window, in seconds of the file. */
export async function hear(whisper: Writer, window: Heard, encoded: Encoded, language: string, isPart = false): Promise<SpokenWord[]> {
  const written = await write(whisper, encoded, language), voice = voiceIn(window);
  let words: TimedWord[] = [];
  if (written) {
    const columns = Math.min(1500, Math.ceil((window.sound.length / RATE) * PLACES));
    const rows = await whisper.attention(encoded, language, written.tokens, columns);
    words = settle(timeWords(wordsOf(written.tokens, language, whisper.tokens), rows), voice, fineLevels(window.sound));
  }
  const found = words.map((w) => inFile(w, window));
  if (isPart) return found;
  for (const gap of voice.flatMap((v) => without(v, words)).filter((g) => g.end - g.start >= MISSED)) {
    const part = partOf(window, gap);
    found.push(...await hear(whisper, part, await whisper.encode(part.sound), language, true));
  }
  return found.sort((a, b) => a.start - b.start);
}

/** The best of a few tries, or null when this is no speech. */
async function write(whisper: Writer, encoded: Encoded, language: string): Promise<Written | null> {
  let best: Written | null = null;
  const prompt = PROMPTS[language];
  const tries = [...(prompt ? [{ temperature: 0, prompt: whisper.tokens.encode(prompt) }] : []), ...TEMPERATURES.map((temperature) => ({ temperature }))];
  for (const options of tries) {
    const written = await whisper.write(encoded, { language, random: dice(1), ...options });
    if (written.noSpeech > 0.6 && written.logprob < DOUBTFUL) return null;
    const text = whisper.tokens.decode(written.tokens);
    if (repeats(text) || (prompt && text.includes(prompt.slice(-20)))) continue;
    if (!best || written.logprob > best.logprob) best = written;
    if (written.logprob > DOUBTFUL) break;
  }
  return best?.tokens.length && !isInvented(whisper.tokens.decode(best.tokens).trim(), best) ? best : null;
}

/** Text that says the same thing again and again can be packed very small. */
function repeats(text: string): boolean {
  const bytes = Buffer.from(text);
  return bytes.length / deflateSync(bytes).length > 2.4;
}

/** What films end with. Whisper has learned it from their subtitles and writes it when it hears no words. */
const CREDITS = /amara\.org|^(untertitel(ung)?|subtitles?|captions?|sous-titr\w+|subt[ií]tulos|sottotitoli|legendas|napisy|ondertitel\w*) (der|des|im auftrag|von|by|provided|r[ée]alis\w+|par|por|a cura|pela|stworzone|ingediend)\b|^copyright (wdr|zdf|swr|ard|br)\b/i;
/** The same, but people do say this as well. */
const FAREWELL = /^(thank(s| you)( (so|very) much)?( for (watching|listening))?|please subscribe.*|bye([ -]bye)?|vielen dank( f[üu]rs? (zuschauen|zuh[öo]ren))?|danke f[üu]rs? (zuschauen|zuh[öo]ren)|bis zum n[äa]chsten mal|you|merci d'avoir regard[ée].*|gracias por ver.*)[.! ]*$/i;

const isInvented = (text: string, { logprob, noSpeech }: Written) => CREDITS.test(text) || (FAREWELL.test(text) && (noSpeech > 0.3 || logprob < -0.7));

/** Always the same chance, so that the same file gives the same words. */
function dice(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

// -------------------------------------------------------------- places in the window and in the file

/** Where somebody speaks, in seconds of the window. */
function voiceIn({ pieces, voice }: Window): Range[] {
  let before = 0;
  return pieces.flatMap((p) => {
    const shift = before - p.from;
    before += p.to - p.from;
    return voice.filter((v) => v.from >= p.from && v.from < p.to).map((v) => ({ start: (v.from + shift) / RATE, end: (Math.min(v.to, p.to) + shift) / RATE }));
  });
}

/** The parts of a range in which there are no words. */
function without(range: Range, words: Range[]): Range[] {
  const out: Range[] = [];
  let { start } = range;
  for (const w of words) {
    if (w.end <= range.start || w.start >= range.end) continue;
    if (w.start > start) out.push({ start, end: w.start });
    start = Math.max(start, w.end);
  }
  if (range.end > start) out.push({ start, end: range.end });
  return out;
}

/** A part of a window without a pause in it, as a window of its own. */
function partOf(window: Heard, range: Range): Heard {
  const { from, to } = { from: Math.round(range.start * RATE), to: Math.round(range.end * RATE) };
  const at = Math.round(inFile({ text: '', ...range }, window).start * RATE), span = { from: at, to: at + to - from };
  return { pieces: [span], voice: [span], until: window.until, sound: window.sound.subarray(from, to) };
}

/** From seconds of the window to seconds of the file. No word reaches from one piece into the next. */
function inFile(w: Range & { text: string }, { pieces }: Window): SpokenWord {
  let { start, end } = w;
  for (const p of pieces) {
    const length = (p.to - p.from) / RATE, at = p.from / RATE;
    if (start < length || p === pieces.at(-1)) return { text: w.text, start: at + start, end: at + Math.min(end, length) };
    start -= length;
    end -= length;
  }
  throw new Error('a window without sound has no words');
}
