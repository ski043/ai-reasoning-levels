// What counts as one word of a text: where lines may break, what the spoken-word highlight marks, and what
// Title.wordTimes counts.

/** Scripts without spaces between words: only a word list knows where one ends. It is the same one whatever the language of the browser is. */
export const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u0e00-\u0eff\u1780-\u17ff]/;
const wordList = new Intl.Segmenter('en', { granularity: 'word' });

/** Where each word of the text begins. Punctuation stays with the word before it. */
export function wordStarts(text: string): number[] {
  const starts = Array.from(text.matchAll(/\S+/g), (m) => m.index);
  if (!UNSPACED.test(text)) return starts;
  const all = new Set(starts);
  for (const w of wordList.segment(text)) if (w.isWordLike && UNSPACED.test(w.segment)) all.add(w.index);
  return [...all].sort((a, b) => a - b);
}

export function wordsOf(text: string): string[] {
  const starts = wordStarts(text);
  return starts.map((from, i) => text.slice(from, starts[i + 1]).trim());
}
