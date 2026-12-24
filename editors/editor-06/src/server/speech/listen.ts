// Hears a whole file: finds the voices, finds out the language, and hands window after window to Whisper.
import type { SpokenWord } from '@shared/speech';
import { hear, type Heard } from './hear';
import { isLanguage } from './languages';
import { RATE } from './mel';
import type { Sound } from './sound';
import { STEP, type VoiceFinder } from './voice';
import type { Encoded, Whisper } from './whisper';
import { Planner } from './windows';

/** Steps that are read in one go: about 8 seconds. */
const READ = 256;
/** Seconds of speech, and agreement, after which the language is certain. Otherwise more windows are heard before anything is written. */
const ENOUGH = 5, AGREED = 0.8, WINDOWS_FOR_LANGUAGE = 4;

export interface Listener {
  language(code: string): void;
  /** The words up to `until`, in seconds, are complete. */
  heard(until: number, words: SpokenWord[]): void;
}

/** Starts at `from` seconds. `language` null: finds it out. */
export async function listen(sound: Sound, { voice, whisper }: { voice: VoiceFinder; whisper: Whisper }, from: number, language: string | null, tell: Listener): Promise<void> {
  const votes = new Map<string, number>();
  let waiting: { window: Heard; encoded: Encoded | null }[] = [], spoken = 0;
  const write = async (window: Heard, encoded: Encoded | null) => tell.heard(window.until / RATE, encoded ? await hear(whisper, window, encoded, language!) : []);
  const decide = async () => {
    if (!votes.size) return;
    language = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    tell.language(language);
    for (const w of waiting) await write(w.window, w.encoded);
    waiting = [];
  };
  for await (const window of windowsOf(sound, voice, Math.round(from * RATE))) {
    const encoded = window.pieces.length ? await whisper.encode(window.sound) : null;
    if (language || (!encoded && !waiting.length)) { await write(window, encoded); continue; }
    waiting.push({ window, encoded });
    if (!encoded) continue;
    const seconds = window.voice.reduce((sum, v) => sum + v.to - v.from, 0) / RATE;
    for (const [code, part] of await whisper.languages(encoded)) if (isLanguage(code)) votes.set(code, (votes.get(code) ?? 0) + part * seconds);
    spoken += seconds;
    if ((spoken > ENOUGH && Math.max(...votes.values()) > AGREED * spoken) || waiting.length >= WINDOWS_FOR_LANGUAGE) await decide();
  }
  await decide();
}

async function* windowsOf(sound: Sound, finder: VoiceFinder, from: number): AsyncGenerator<Heard> {
  const planner = new Planner(from), voiceIn = finder.listen();
  /** The sound from `start` on, as far as it is still needed. */
  let start = from, kept = new Float32Array(0);
  for (let at = from, ended = false; !ended;) {
    const count = Math.min(READ * STEP, sound.length - at);
    ended = at + count >= sound.length;
    if (count > 0) {
      const next = await sound.read(at, count);
      planner.push(await voiceIn(next), loudness(next));
      kept = join([kept, next]);
      at += count;
    }
    for (let w = planner.next(ended); w; w = planner.next(ended)) {
      const inside = (s: { from: number; to: number }) => ({ from: s.from, to: Math.min(s.to, sound.length) }), pieces = w.pieces.map(inside);
      yield { pieces, voice: w.voice.map(inside), until: Math.min(w.until, sound.length), sound: join(pieces.map((p) => kept.subarray(p.from - start, p.to - start))) };
      kept = kept.slice(w.until - start);
      start = w.until;
    }
  }
}

function join(parts: Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Energy of each step. */
function loudness(sound: Float32Array): number[] {
  return Array.from({ length: Math.ceil(sound.length / STEP) }, (_, i) => sound.subarray(i * STEP, (i + 1) * STEP).reduce((sum, x) => sum + x * x, 0));
}
