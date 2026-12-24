// Search that forgives: letters may be left out, words may come in any order, and other names for the same thing work too.

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isLetter = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const isWordStart = (s: string, i: number) => !isLetter(s[i - 1]);

export interface Hit { /** Higher is better. */ score: number; /** Positions of the letters that were found in the label. */ marks: number[] }

const run = (from: number, length: number) => Array.from({ length }, (_, i) => from + i);

/** One typed word in a label: best at the start of a word, then inside one, then as scattered letters. */
function findWord(label: string, word: string): Hit | null {
  let best = -1;
  for (let at = label.indexOf(word); at >= 0; at = label.indexOf(word, at + 1)) {
    if (isWordStart(label, at)) return { score: (at === 0 ? 100 : 80) + word.length, marks: run(at, word.length) };
    if (best < 0) best = at;
  }
  if (best >= 0) return { score: 36 + word.length, marks: run(best, word.length) };
  return word.length < 2 ? null : scattered(label, word);
}

/** The letters in order, for "spl" or "adtit". The first one has to begin a word, or everything would match. */
function scattered(label: string, word: string): Hit | null {
  let best: Hit | null = null;
  for (let start = label.indexOf(word[0]); start >= 0; start = label.indexOf(word[0], start + 1)) {
    if (!isWordStart(label, start)) continue;
    const marks = [start];
    for (const letter of word.slice(1)) {
      const from = marks.at(-1)! + 1, next = label.indexOf(letter, from);
      if (next < 0) break;
      marks.push(next);
    }
    if (marks.length < word.length) continue;
    const jumps = marks.filter((m, i) => i > 0 && m !== marks[i - 1] + 1 && !isWordStart(label, m)).length, spread = marks.at(-1)! - start - word.length;
    // Letters from all over the place are an accident, not a match.
    if (jumps > 1 || spread > 14) continue;
    const score = 40 - 8 * jumps - spread / 2;
    if (!best || score > best.score) best = { score, marks };
  }
  return best;
}

/** What is typed as "chapters" may be called "chapter". The other way round it is found anyway, as a beginning. */
const forms = (word: string): string[] => (word.length > 3 && /[^s]s$/.test(word) ? [word, word.slice(0, -1)] : [word]);

/** One typed word, in the label or in the other words. */
function find(name: string, other: string, word: string): Hit | null {
  const hit = findWord(name, word);
  let side = 0;
  // "wav" means the kind of file rather than the waveform.
  for (let at = other.indexOf(word); at >= 0; at = other.indexOf(word, at + 1)) side = Math.max(side, isWordStart(other, at) ? (isLetter(other[at + word.length]) ? 45 : 60) : word.length > 2 ? 15 : 0);
  return hit && hit.score >= side ? hit : side ? { score: side, marks: [] } : null;
}

/** `also`: other words this can be found by. They count less than the label itself. */
export function match(query: string, label: string, also = ''): Hit | null {
  const words = plain(query).split(/\s+/).filter(Boolean), name = plain(label), other = plain(also);
  if (!words.length) return { score: 0, marks: [] };
  let score = 0;
  const marks = new Set<number>();
  for (const w of words) {
    const hit = forms(w).flatMap((f) => find(name, other, f) ?? []).sort((a, b) => b.score - a.score)[0];
    if (!hit) return null;
    score += hit.score;
    hit.marks.forEach((m) => marks.add(m));
  }
  // Of two equal matches the shorter name is meant.
  return { score: score / words.length - name.length / 50 + (name.startsWith(plain(query).trim()) ? 20 : 0), marks: [...marks].sort((a, b) => a - b) };
}
