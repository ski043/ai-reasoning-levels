import { spokenRanges, type SpokenWord } from '../edit/script.ts';
import { api } from '../lib/api.ts';
import { Store } from '../lib/store.ts';
import { doc, mediaOf } from './editor.ts';

/** What was said in the files of this video. The server listens, and remembers it. */

export interface Heard {
  language: string | null;
  words: SpokenWord[];
  /** Parts of the file that were listened to, in seconds. */
  have: [number, number][];
}

const LANGUAGE = 'kerf:language';
const kept = (): string => { try { return localStorage.getItem(LANGUAGE) ?? 'auto'; } catch { return 'auto'; } };
export const speech = new Store<{ known: ReadonlyMap<string, Heard>; busy: { ready: number; text: string } | null; language: string }>({ known: new Map(), busy: null, language: kept() });

export function setLanguage(language: string): void {
  if (language === speech.get().language) return;
  try { localStorage.setItem(LANGUAGE, language); } catch { /* private window */ }
  speech.set({ language, known: new Map() });
}

export interface HearOptions {
  language: string;
  english?: boolean;
  /** Only takes what was heard before. */
  look?: boolean;
  signal?: AbortSignal;
  onProgress?: (ready: number, text: string) => void;
}

/** The words of everything that is spoken on the timeline. */
export async function hear(o: HearOptions): Promise<Map<string, Heard>> {
  const files = [...spokenRanges(doc(), mediaOf)];
  const total = files.reduce((sum, [, list]) => sum + list.reduce((n, [a, b]) => n + b - a, 0), 0);
  const all = new Map<string, Heard>();
  let past = 0;
  for (const [id, ranges] of files) {
    const heard: Heard = { language: null, words: [], have: [] };
    for (const [from, to] of ranges) {
      for (;;) {
        const answer = await api.speech(id, from, to, o.language, { english: o.english, look: o.look }, o.signal);
        o.onProgress?.((past + answer.ready * (to - from)) / Math.max(0.1, total), answer.words.slice(-14).map((w) => w.w).join(' '));
        heard.language ??= answer.language;
        if (answer.done) { heard.words.push(...answer.words); heard.have.push([from, to]); }
        if (answer.done || o.look) break;
      }
      past += to - from;
    }
    if (heard.have.length > 0) {
      // A word on the border of two parts belongs to both.
      heard.words = heard.words.sort((a, b) => a.s - b.s).filter((w, i, list) => i === 0 || w.s !== list[i - 1].s || w.w !== list[i - 1].w);
      all.set(id, heard);
    }
  }
  return all;
}

/** Seconds of speech on the timeline that nobody has listened to yet. */
export function unheard(known: ReadonlyMap<string, Heard>): number {
  let sum = 0;
  for (const [id, ranges] of spokenRanges(doc(), mediaOf)) {
    const have = known.get(id)?.have ?? [];
    for (const [from, to] of ranges) {
      let left = to - from;
      for (const [a, b] of have) left -= Math.max(0, Math.min(b, to) - Math.max(a, from));
      sum += Math.max(0, left);
    }
  }
  return sum;
}

export const remember = (all: ReadonlyMap<string, Heard>): void => speech.set((s) => ({ known: new Map([...s.known, ...all]) }));

let running: AbortController | null = null;
/** Listens to everything that is new, for the script. */
export async function listen(): Promise<void> {
  running?.abort();
  const mine = (running = new AbortController());
  speech.set({ busy: { ready: 0, text: '' } });
  try {
    const all = await hear({ language: speech.get().language, signal: mine.signal, onProgress: (ready, text) => { if (running === mine) speech.set({ busy: { ready, text } }); } });
    remember(all);
  } finally {
    if (running === mine) { running = null; speech.set({ busy: null }); }
  }
}
export const stopListening = (): void => { running?.abort(); running = null; speech.set({ busy: null }); };
