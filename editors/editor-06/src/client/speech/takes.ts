// Sentences that were said again straight away, because the first try went wrong. The last one is the one to keep.
import { plain, type HeardWord } from './heard';
import type { WordSpan } from './cut';

/** A first try: the words up to the place where the sentence begins again. `sure`: nothing gets lost with it. */
export interface Take extends WordSpan { sure: boolean }

/** Fewer words in common can be a figure of speech. */
const FEWEST = 4;
const LONGEST = 60;
/** One word in so many may differ. More would also catch "We fight on the beaches. We fight on the hills." */
const SLIP = 8;
/** With another ending so many first words have to agree, and people take a breath before they say it again. */
const SAME_START = 5, BREATH = 0.8;

const ENDS = /[.!?…。！？]["'”’»)\]]*$/;

/** Words from `a` and from `b` on that agree, allowing a word here and there to differ. `n`: at most so many of `a`. */
function common(said: readonly string[], a: number, b: number, n: number): number {
  let i = 0, j = 0, same = 0;
  while (i < n && b + j < said.length) {
    if (said[a + i] === said[b + j]) { same++; i++; j++; continue; }
    if (said[a + i + 1] === said[b + j + 1]) { i++; j++; } else if (said[a + i + 1] === said[b + j]) i++; else if (said[a + i] === said[b + j + 1]) j++; else { i++; j++; }
  }
  return same;
}

/** Where the sentence that begins at `a` is said again with another ending; -1: nowhere. */
function reworded(words: readonly HeardWord[], said: readonly string[], a: number): number {
  for (let b = a + 1; b <= a + LONGEST && b + SAME_START <= words.length; b++) {
    const agree = () => said.slice(b, b + SAME_START).every((w, i) => w === said[a + i]);
    if (b - a >= SAME_START && words[b].start - words[b - 1].end >= BREATH && agree() && new Set(said.slice(b, b + SAME_START)).size >= FEWEST) return b;
    // Only the sentence that follows can be another try.
    if (ENDS.test(words[b - 1].text)) return -1;
  }
  return -1;
}

export function firstTries(words: readonly HeardWord[]): Take[] {
  const said = words.map((w) => plain(w.text)), out: Take[] = [];
  const begins = (i: number) => i === 0 || ENDS.test(words[i - 1].text) || words[i].start - words[i - 1].end > 0.35 || words[i].item !== words[i - 1].item;
  for (let a = 0; a < words.length; a++) {
    const before = out.length;
    for (let b = a + FEWEST; b <= a + LONGEST && b + FEWEST <= words.length; b++) {
      if (said[a] !== said[b] || said[a + 1] !== said[b + 1]) continue;
      const n = b - a, different = new Set(said.slice(a, b)).size;
      // "on and on and on and" is no second try. Without a pause or a full stop the words have to say it alone.
      if (different < (begins(a) && begins(b) ? FEWEST - 1 : FEWEST)) continue;
      // Everything said before the second start has to come again, or it was not a try but another sentence.
      if (common(said, a, b, n) < n - Math.floor(n / SLIP)) continue;
      out.push({ from: a, to: b - 1, sure: true });
      a = b - 1;
      break;
    }
    const again = out.length === before && begins(a) ? reworded(words, said, a) : -1;
    if (again > 0) { out.push({ from: a, to: again - 1, sure: false }); a = again - 1; }
  }
  return out;
}
