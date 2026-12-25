// One transcription from start to finish: find the speech, cut it into windows,
// let the model read each one and tidy up the words.
import { deflateSync } from 'node:zlib';
import type { TranscriptWord } from '../types.ts';
import { STEP, analyzePcm, findSpeech, planWindows, readWindow, speechThreshold, toSource } from './audio.ts';
import type { Window } from './audio.ts';
import type { RawWord, SpeechModel } from './model.ts';
import { collapseRepeats, dropPhantoms, groupCharacters, snapToSound, stripTags, tidy } from './words.ts';

export interface Transcript {
  /** language code, absent when nothing was heard and none was asked for */
  language?: string;
  words: TranscriptWord[];
}

/** very repetitive text compresses unusually well: the model is stuck in a loop */
export function looksStuck(words: RawWord[]): boolean {
  if (words.length < 24) return false;
  const text = Buffer.from(words.map((w) => w.text).join(''));
  return text.length / deflateSync(text).length > 2.6;
}

/** languages written without spaces between words */
const UNSPACED = new Set(['zh', 'ja', 'th', 'lo', 'my', 'yue']);

/** window times -> file times; words past the end of the audio are inventions */
export function place(raw: RawWord[], window: Window, language: string): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const w of raw) {
    if (!(w.start < window.length - 0.02)) continue;
    const end = w.end === null || !Number.isFinite(w.end) ? w.start + 0.3 : w.end;
    const start = toSource(window, w.start);
    const word = { text: w.text.trim(), start, end: Math.max(start, toSource(window, Math.min(end, window.length), true)) };
    // "aujourd" + "'hui": no space in front means the previous word goes on
    const last = out[out.length - 1];
    if (last && word.text && !/^\s/.test(w.text) && !UNSPACED.has(language) && word.start - last.end < 0.3 && !/[[\](){}♪<>]/.test(word.text)) {
      last.text += word.text;
      last.end = Math.max(last.end, word.end);
    } else out.push(word);
  }
  return out;
}

async function detectLanguage(model: SpeechModel, file: string, env: Parameters<typeof readWindow>[1], windows: Window[]): Promise<string> {
  // ask about the windows with the most speech until one answer is clear
  const sample = [...windows].sort((a, b) => b.speech - a.speech).slice(0, 3);
  const total = new Map<string, number>();
  for (let i = 0; i < sample.length; i++) {
    const result = await model.detect(await readWindow(file, env, sample[i]));
    for (const r of result.slice(0, 8)) total.set(r.language, (total.get(r.language) ?? 0) + r.probability * Math.max(0.2, sample[i].speech));
    if (result[0]?.probability > 0.8 && sample[i].speech > 2) return result[0].language;
  }
  let best = 'en';
  let score = 0;
  for (const [language, value] of total) {
    if (value > score) {
      best = language;
      score = value;
    }
  }
  return best;
}

export interface RecognizeHooks {
  onProgress?: (p: number, language?: string) => void;
  /** asked often; a run that should stop throws */
  shouldStop?: () => boolean;
}

export async function recognize(
  loadModel: () => Promise<SpeechModel>,
  pcmPath: string,
  language: string | null,
  { onProgress = () => {}, shouldStop = () => false }: RecognizeHooks = {},
): Promise<Transcript> {
  const check = () => {
    if (shouldStop()) throw new Error('Transcription was stopped');
  };
  check();
  const env = await analyzePcm(pcmPath);
  const regions = findSpeech(env);
  const windows = planWindows(env, regions);
  onProgress(0.03);
  if (!windows.length) return { words: [], ...(language ? { language } : {}) };

  const model = await loadModel();
  check();
  onProgress(0.06);
  const spoken = language ?? (await detectLanguage(model, pcmPath, env, windows));
  check();
  onProgress(0.08, spoken);

  const total = windows.reduce((a, w) => a + w.length, 0);
  let done = 0;
  const words: TranscriptWord[] = [];
  for (const window of windows) {
    const audio = await readWindow(pcmPath, env, window);
    const at = (seconds: number) => onProgress(0.08 + 0.91 * ((done + Math.min(seconds, window.length) * 0.9) / total), spoken);
    let raw = await model.transcribe(audio, spoken, { onPosition: at, shouldStop });
    check();
    if (looksStuck(raw)) raw = await model.transcribe(audio, spoken, { strict: true, shouldStop });
    check();
    let found = stripTags(place(raw, window, spoken));
    found = collapseRepeats(found, regions);
    found = dropPhantoms(found, regions);
    words.push(...found);
    done += window.length;
    onProgress(0.08 + 0.91 * (done / total), spoken);
  }
  const snapped = snapToSound(words, env.db, STEP, speechThreshold(env.db), env.bright);
  return { language: spoken, words: groupCharacters(tidy(snapped, env.duration)) };
}
